"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Badge, Button, Card, Eyebrow, Field, inputClass } from "@/components/ui";
import { BusyOverlay } from "@/components/busy-overlay";
import {
  assertRpFrozen,
  base64UrlToBytes,
  browserHandoff,
  buildAuthenticationOptions,
  buildRegistrationOptions,
  bytesToBase64Url,
  checkClientData,
  classifyCeremonyError,
  decideAuthRoute,
  enrolPasskey,
  probeCapabilities,
  signWithPasskey,
  type AuthRole,
  type AuthRoute,
} from "@/lib/auth/passkey";
import {
  deviceKeySupported,
  enrolDeviceKey,
  unlockDeviceKey,
  validatePin,
  verifyDeviceSignature,
  type DeviceKeyRecord,
} from "@/lib/auth/device-key";
import { passkeyIdentityFromRegistration } from "@/lib/auth/signer-identity";
import {
  deviceKeyStorageKey,
  enrolPath,
  formatBannerTimestamp,
  FROZEN_ORIGIN,
  FROZEN_RP_ID,
  originVerdict,
  passkeyStorageKey,
  truncateCredentialId,
  type EnrolBanner,
  type OriginVerdict,
} from "@/lib/auth/enrol-surface";

const ROLE_LABEL: Record<AuthRole, string> = {
  payer: "Payer",
  spender: "Spender",
  seller: "Seller",
};

type StoredPasskey = { credentialId: string; userHandle: string; createdAtMs: number; publicKey?: string };

async function fetchChallenge(): Promise<Uint8Array> {
  const res = await fetch("/api/auth/challenge", { cache: "no-store" });
  if (!res.ok) throw new Error(`challenge request failed (${res.status})`);
  const body = (await res.json()) as { challenge?: string };
  if (!body.challenge) throw new Error("challenge response missing challenge");
  return base64UrlToBytes(body.challenge);
}

function credentialsApi() {
  return {
    create: (options: { publicKey: Record<string, unknown> }) =>
      navigator.credentials.create(options as unknown as CredentialCreationOptions),
    get: (options: { publicKey: Record<string, unknown> }) =>
      navigator.credentials.get(options as unknown as CredentialRequestOptions),
  };
}

export function EnrolSurface({ initialRole }: { initialRole: AuthRole }) {
  const [role, setRole] = useState<AuthRole>(initialRole);
  const [origin, setOrigin] = useState<OriginVerdict | null>(null);
  const [route, setRoute] = useState<AuthRoute | null>(null);
  const [stored, setStored] = useState<StoredPasskey | null>(null);
  const [deviceRecord, setDeviceRecord] = useState<DeviceKeyRecord | null>(null);
  const [deviceSupported, setDeviceSupported] = useState<boolean | null>(null);
  const [pin, setPin] = useState("");
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const busy = busyLabel !== null;
  const [status, setStatus] = useState<string>("Checking this phone…");
  const [banner, setBanner] = useState<EnrolBanner | null>(null);
  const bannerRef = useRef<HTMLDivElement>(null);

  // A fingerprint prompt covers the page; when it closes the result must be
  // impossible to miss, so bring the banner into view and focus it.
  useEffect(() => {
    if (!banner || banner.kind === "working") return;
    bannerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    bannerRef.current?.focus({ preventScroll: true });
  }, [banner]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setBusyLabel("Checking this phone…");
      try {
        setOrigin(originVerdict(window.location.hostname));
        try {
          const raw = window.localStorage.getItem(passkeyStorageKey(role));
          if (!cancelled) setStored(raw ? (JSON.parse(raw) as StoredPasskey) : null);
          const rawDevice = window.localStorage.getItem(deviceKeyStorageKey(role));
          if (!cancelled) {
            setDeviceRecord(rawDevice ? (JSON.parse(rawDevice) as DeviceKeyRecord) : null);
          }
        } catch {
          if (!cancelled) {
            setStored(null);
            setDeviceRecord(null);
          }
        }
        const caps = await probeCapabilities(window);
        if (cancelled) return;
        const decided = decideAuthRoute(caps);
        setRoute(decided);
        setDeviceSupported(await deviceKeySupported().catch(() => false));
        if (cancelled) return;
        setStatus(
          decided.kind === "passkey"
            ? "This phone can use a passkey. Enrol below, then sign once to prove it."
            : decided.kind === "handoff-to-browser"
              ? decided.reason
              : `Passkey route unavailable: ${decided.reason} Use the PIN fallback below.`,
        );
      } catch (err) {
        if (!cancelled) {
          setRoute(null);
          setDeviceSupported(false);
          setStatus(
            `Could not finish checking this phone: ${err instanceof Error ? err.message : "unknown error"}. Try the PIN fallback below.`,
          );
        }
      } finally {
        if (!cancelled) setBusyLabel(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [role]);

  const blocked = origin?.kind === "blocked";
  const rpId = origin && origin.kind !== "blocked" ? origin.rpId : FROZEN_RP_ID;

  async function run(workingTitle: string, fn: () => Promise<EnrolBanner>) {
    setBusyLabel(workingTitle);
    setBanner({
      kind: "working",
      title: workingTitle,
      detail: "Approve with fingerprint or phone PIN when the prompt appears.",
      nextStep: "Wait for the green or red result banner here.",
      atMs: Date.now(),
    });
    try {
      const result = await fn();
      setBanner(result);
      setStatus(result.detail);
    } catch (err) {
      const kind = classifyCeremonyError(err);
      const detail =
        kind === "user-cancelled-or-timeout"
          ? "Cancelled or timed out. Nothing changed."
          : kind === "already-enrolled"
            ? "This phone already has a HouseRules passkey for this role."
            : err instanceof Error
              ? err.message
              : "Something failed. Nothing changed.";
      setBanner({
        kind: "error",
        title: "✕ Not done — see below",
        detail,
        nextStep:
          kind === "already-enrolled"
            ? "Next: tap “Sign test” and approve again."
            : "Next: try once more, or use the PIN fallback below.",
        atMs: Date.now(),
      });
      setStatus(detail);
    } finally {
      setBusyLabel(null);
    }
  }

  function enrol() {
    void run("Enrolling passkey…", async () => {
      if (!origin || origin.kind === "blocked") throw new Error(origin?.reason ?? "Checking origin…");
      assertRpFrozen({
        appUrl: window.location.origin,
        frozenRpId: FROZEN_RP_ID,
        rehearsal: origin.kind === "localhost-rehearsal",
      });
      const challenge = await fetchChallenge();
      const userHandle = crypto.getRandomValues(new Uint8Array(16));
      const options = buildRegistrationOptions({
        rpId,
        rpName: "HouseRules",
        userHandle,
        userDisplayName: `HouseRules ${ROLE_LABEL[role]}`,
        challenge,
        excludeCredentialIds: stored ? [base64UrlToBytes(stored.credentialId)] : [],
      });
      const credential = (await enrolPasskey({
        credentials: credentialsApi(),
        userAgent: navigator.userAgent,
        options,
      })) as PublicKeyCredential | null;
      if (!credential) throw new Error("No credential returned by this phone.");
      const response = credential.response as AuthenticatorAttestationResponse;
      const checked = checkClientData(new Uint8Array(response.clientDataJSON), {
        type: "webauthn.create",
        challenge,
        origin: window.location.origin,
      });
      if (!checked.ok) throw new Error(`Passkey created but check failed: ${checked.reason}`);
      const identity = await passkeyIdentityFromRegistration(credential);
      const record: StoredPasskey = {
        credentialId: identity.credentialId as string,
        userHandle: bytesToBase64Url(userHandle),
        createdAtMs: Date.now(),
        publicKey: identity.publicKey,
      };
      window.localStorage.setItem(passkeyStorageKey(role), JSON.stringify(record));
      setStored(record);
      return {
        kind: "success",
        title: "✓ Passkey enrolled",
        detail: `Passkey enrolled for ${ROLE_LABEL[role]} on this phone, public key captured for the testnet account. No money moved yet.`,
        nextStep: "Next: tap “Sign test” and approve with fingerprint/PIN again.",
        atMs: record.createdAtMs,
        credentialId: record.credentialId,
      };
    });
  }

  function signTest() {
    void run("Waiting for fingerprint/PIN…", async () => {
      if (!origin || origin.kind === "blocked") throw new Error(origin?.reason ?? "Checking origin…");
      const challenge = await fetchChallenge();
      const options = buildAuthenticationOptions({
        rpId,
        challenge,
        allowCredentialIds: stored ? [base64UrlToBytes(stored.credentialId)] : [],
      });
      const credential = (await signWithPasskey({
        credentials: credentialsApi(),
        userAgent: navigator.userAgent,
        options,
      })) as PublicKeyCredential | null;
      if (!credential) throw new Error("No signature returned by this phone.");
      const response = credential.response as AuthenticatorAssertionResponse;
      const checked = checkClientData(new Uint8Array(response.clientDataJSON), {
        type: "webauthn.get",
        challenge,
        origin: window.location.origin,
      });
      if (!checked.ok) throw new Error(`Signature check failed: ${checked.reason}`);
      const credentialId = bytesToBase64Url(new Uint8Array(credential.rawId));
      if (!stored) {
        const record: StoredPasskey = { credentialId, userHandle: "", createdAtMs: Date.now() };
        window.localStorage.setItem(passkeyStorageKey(role), JSON.stringify(record));
        setStored(record);
      }
      return {
        kind: "success",
        title: "✓ Sign test passed",
        detail: `Fingerprint/PIN on this phone approved as ${ROLE_LABEL[role]}. Testnet device proof only — no payment was made.`,
        nextStep: "Next: report phone model + this result. Phone gate step done for this role.",
        atMs: Date.now(),
        credentialId,
      };
    });
  }

  function enrolFallback() {
    void run("Enrolling PIN fallback…", async () => {
      if (blocked) throw new Error(origin.reason);
      const verdict = validatePin(pin);
      if (!verdict.ok) throw new Error(verdict.reason);
      const record = await enrolDeviceKey({ pin });
      window.localStorage.setItem(deviceKeyStorageKey(role), JSON.stringify(record));
      setDeviceRecord(record);
      setPin("");
      return {
        kind: "success",
        title: "✓ PIN fallback enrolled",
        detail: `PIN fallback enrolled for ${ROLE_LABEL[role]}. Key stays on this phone, encrypted under your PIN.`,
        nextStep: "Next: enter the PIN again and tap “Unlock + sign”.",
        atMs: record.createdAtMs,
        credentialId: record.publicKey,
      };
    });
  }

  function unlockFallback() {
    void run("Unlocking PIN fallback…", async () => {
      if (!deviceRecord) throw new Error("No PIN fallback enrolled on this phone yet.");
      const unlocked = await unlockDeviceKey({ record: deviceRecord, pin });
      const message = new TextEncoder().encode(`HouseRules ${role} sign test`);
      const signature = await unlocked.sign(message);
      const ok = await verifyDeviceSignature({
        publicKeyRaw: unlocked.publicKeyRaw,
        signature,
        data: message,
      });
      setPin("");
      if (!ok) throw new Error("Fallback signature did not verify.");
      return {
        kind: "success",
        title: "✓ PIN fallback sign passed",
        detail: `PIN fallback unlock + sign passed for ${ROLE_LABEL[role]}. Device test only — no payment was made.`,
        nextStep: "Next: report phone model + this result.",
        atMs: Date.now(),
        credentialId: deviceRecord.publicKey,
      };
    });
  }

  function clearTest() {
    window.localStorage.removeItem(passkeyStorageKey(role));
    window.localStorage.removeItem(deviceKeyStorageKey(role));
    setStored(null);
    setDeviceRecord(null);
    setBanner({
      kind: "info",
      title: "Test enrolment cleared",
      detail: "Cleared from this browser. The passkey itself may still exist in your phone credential manager.",
      nextStep: "Next: enrol again above if you want to retest.",
      atMs: Date.now(),
    });
    setStatus("Test enrolment cleared from this browser.");
  }

  const handoff =
    route?.kind === "handoff-to-browser" && typeof window !== "undefined"
      ? browserHandoff(`${FROZEN_ORIGIN}${enrolPath(role)}`, navigator.userAgent)
      : null;

  return (
    <div className="space-y-4">
      <BusyOverlay
        busy={
          busyLabel
            ? {
                label: busyLabel,
                detail: "Approve with fingerprint or phone PIN if prompted. Please wait — do not tap again.",
              }
            : null
        }
      />
      <div>
        <Eyebrow>Enrol · testnet device test</Eyebrow>
        <h1 className="mt-1 text-3xl font-extrabold">Enrol this phone</h1>
        <p className="mt-2 text-base text-black/70">
          Fingerprint/PIN passkey first, PIN fallback if the phone cannot. This proves the phone
          only — no account is funded and no money moves.
        </p>
      </div>

      {banner ? (
        <div
          ref={bannerRef}
          tabIndex={-1}
          role={banner.kind === "error" ? "alert" : "status"}
          aria-live={banner.kind === "error" ? "assertive" : "polite"}
          className={`rounded-3xl border-2 p-5 outline-none ${
            banner.kind === "success"
              ? "border-pine bg-mint text-pine-dark"
              : banner.kind === "error"
                ? "border-clay bg-clay-soft text-clay"
                : "border-black/20 bg-white text-ink"
          }`}
        >
          <p className="text-2xl font-extrabold">{banner.title}</p>
          <p className="mt-2 text-base font-semibold">{banner.detail}</p>
          <p className="mt-2 text-base font-bold">{banner.nextStep}</p>
          <p className="mt-3 text-sm font-semibold opacity-80">
            {formatBannerTimestamp(banner.atMs)}
            {banner.credentialId ? ` · ID ${truncateCredentialId(banner.credentialId)}` : ""}
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Role">
        {(Object.keys(ROLE_LABEL) as AuthRole[]).map((r) => (
          <button
            key={r}
            type="button"
            disabled={busy}
            onClick={() => { setRole(r); setBanner(null); }}
            aria-pressed={role === r}
            className={`rounded-2xl px-3 py-3 text-sm font-bold ${
              role === r ? "bg-pine text-white" : "border border-black/15 bg-white text-ink"
            }`}
          >
            {ROLE_LABEL[r]}
          </button>
        ))}
      </div>

      <Card>
        <div className="flex flex-wrap gap-2">
          <Badge tone={blocked ? "clay" : "mint"}>
            {origin === null
              ? "Checking origin…"
              : origin.kind === "frozen"
                ? `Frozen origin ✓ ${FROZEN_RP_ID}`
                : origin.kind === "localhost-rehearsal"
                  ? "Localhost rehearsal only"
                  : "Wrong origin — enrolment blocked"}
          </Badge>
          <Badge tone="amber">Testnet · no real money</Badge>
          {stored ? <Badge>Passkey on this phone ✓</Badge> : null}
          {deviceRecord ? <Badge>PIN fallback on this phone ✓</Badge> : null}
        </div>
        <p className="mt-3 text-sm font-semibold" aria-live="polite">{status}</p>
        {blocked ? (
          <a href={`${FROZEN_ORIGIN}${enrolPath(role)}`} className="mt-3 block rounded-2xl bg-pine px-5 py-4 text-center text-base font-bold text-white">
            Open frozen origin to enrol
          </a>
        ) : null}
        {handoff ? (
          <a href={handoff.href} className="mt-3 block rounded-2xl bg-pine px-5 py-4 text-center text-base font-bold text-white">
            Open in Chrome to enrol
          </a>
        ) : null}
        {handoff ? <p className="mt-2 text-xs text-black/60">{handoff.instruction}</p> : null}
      </Card>

      <Card>
        <h2 className="text-lg font-bold">1 · Passkey (fingerprint / phone PIN)</h2>
        <p className="mt-1 text-sm text-black/70">
          Tap Enrol, approve with fingerprint or phone PIN, then Sign test and approve again.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button onClick={enrol} disabled={busy || blocked || route?.kind === "handoff-to-browser"}>
            Enrol passkey
          </Button>
          <Button variant="ghost" onClick={signTest} disabled={busy || blocked || route?.kind === "handoff-to-browser"}>
            Sign test
          </Button>
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-bold">2 · PIN fallback (no passkey)</h2>
        <p className="mt-1 text-sm text-black/70">
          {deviceSupported === false
            ? "This browser cannot create the Ed25519 device key. Use passkey or another phone."
            : "Choose a 4–6 digit PIN that is not easy to guess. It only unlocks the key on this phone."}
        </p>
        <div className="mt-3">
          <Field id="enrol-pin" label="PIN">
            <input
              id="enrol-pin"
              className={inputClass}
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pin}
              disabled={busy}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              placeholder="4–6 digits"
            />
          </Field>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button onClick={enrolFallback} disabled={busy || blocked || deviceSupported === false}>
            Enrol PIN fallback
          </Button>
          <Button variant="ghost" onClick={unlockFallback} disabled={busy || blocked || !deviceRecord}>
            Unlock + sign
          </Button>
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-bold">What this does not do yet</h2>
        <p className="mt-1 text-sm text-black/70">
          No smart account is deployed, no signer is registered on-chain, and no seller balance is
          created by this test. Those steps come after the phone gate passes. Wrong PINs and
          cancelled prompts are findings — record them, do not call them passes.
        </p>
        <div className="mt-3 flex flex-wrap gap-3 text-sm font-bold text-pine">
          <Link href="/payer">Payer →</Link>
          <Link href="/spender">Spender →</Link>
          <Link href="/seller/claim">Seller claim →</Link>
          <button type="button" disabled={busy} onClick={clearTest} className="text-clay disabled:opacity-40">Clear test enrolment</button>
        </div>
      </Card>
    </div>
  );
}
