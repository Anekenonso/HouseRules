"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Badge, Button, Card, Eyebrow, Field, inputClass } from "@/components/ui";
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
import {
  deviceKeyStorageKey,
  enrolPath,
  FROZEN_ORIGIN,
  FROZEN_RP_ID,
  originVerdict,
  passkeyStorageKey,
  type OriginVerdict,
} from "@/lib/auth/enrol-surface";

const ROLE_LABEL: Record<AuthRole, string> = {
  payer: "Payer",
  spender: "Spender",
  seller: "Seller",
};

type StoredPasskey = { credentialId: string; userHandle: string; createdAtMs: number };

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
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>("Checking this phone…");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
    setOrigin(originVerdict(window.location.hostname));
    try {
      const raw = window.localStorage.getItem(passkeyStorageKey(role));
      setStored(raw ? (JSON.parse(raw) as StoredPasskey) : null);
      const rawDevice = window.localStorage.getItem(deviceKeyStorageKey(role));
      setDeviceRecord(rawDevice ? (JSON.parse(rawDevice) as DeviceKeyRecord) : null);
    } catch {
      setStored(null);
      setDeviceRecord(null);
    }
      const caps = await probeCapabilities(window);
      const decided = decideAuthRoute(caps);
      setRoute(decided);
      setDeviceSupported(await deviceKeySupported().catch(() => false));
      setStatus(
        decided.kind === "passkey"
          ? "This phone can use a passkey. Enrol below, then sign once to prove it."
          : decided.kind === "handoff-to-browser"
            ? decided.reason
            : `Passkey route unavailable: ${decided.reason} Use the PIN fallback below.`,
      );
    })();
  }, [role]);

  const blocked = origin?.kind === "blocked";
  const rpId = origin && origin.kind !== "blocked" ? origin.rpId : FROZEN_RP_ID;

  async function run(fn: () => Promise<string>) {
    setBusy(true);
    setError(null);
    try {
      setStatus(await fn());
    } catch (err) {
      const kind = classifyCeremonyError(err);
      setError(
        kind === "user-cancelled-or-timeout"
          ? "Cancelled or timed out. Nothing was enrolled. Try once more, or use the PIN fallback."
          : kind === "already-enrolled"
            ? "This phone already has a HouseRules passkey for this role. Tap “Sign test” instead."
            : err instanceof Error
              ? err.message
              : "Something failed. Nothing was enrolled.",
      );
    } finally {
      setBusy(false);
    }
  }

  function enrol() {
    void run(async () => {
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
      const record: StoredPasskey = {
        credentialId: bytesToBase64Url(new Uint8Array(credential.rawId)),
        userHandle: bytesToBase64Url(userHandle),
        createdAtMs: Date.now(),
      };
      window.localStorage.setItem(passkeyStorageKey(role), JSON.stringify(record));
      setStored(record);
      return `Passkey enrolled for ${ROLE_LABEL[role]} on this phone. Now tap “Sign test”. Device test only — no account or money moved yet.`;
    });
  }

  function signTest() {
    void run(async () => {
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
      if (!stored) {
        const record: StoredPasskey = {
          credentialId: bytesToBase64Url(new Uint8Array(credential.rawId)),
          userHandle: "",
          createdAtMs: Date.now(),
        };
        window.localStorage.setItem(passkeyStorageKey(role), JSON.stringify(record));
        setStored(record);
      }
      return `Sign test passed for ${ROLE_LABEL[role]}. Fingerprint/PIN on this phone can approve. Testnet device proof only — no payment was made.`;
    });
  }

  function enrolFallback() {
    void run(async () => {
      if (blocked) throw new Error(origin.reason);
      const verdict = validatePin(pin);
      if (!verdict.ok) throw new Error(verdict.reason);
      const record = await enrolDeviceKey({ pin });
      window.localStorage.setItem(deviceKeyStorageKey(role), JSON.stringify(record));
      setDeviceRecord(record);
      setPin("");
      return `PIN fallback enrolled for ${ROLE_LABEL[role]}. Key stays on this phone, encrypted under your PIN. Now unlock + sign below.`;
    });
  }

  function unlockFallback() {
    void run(async () => {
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
      return `PIN fallback unlock + sign passed for ${ROLE_LABEL[role]}. Device test only — no payment was made.`;
    });
  }

  function clearTest() {
    window.localStorage.removeItem(passkeyStorageKey(role));
    window.localStorage.removeItem(deviceKeyStorageKey(role));
    setStored(null);
    setDeviceRecord(null);
    setError(null);
    setStatus("Test enrolment cleared from this browser. The passkey itself may still exist in your phone credential manager.");
  }

  const handoff =
    route?.kind === "handoff-to-browser" && typeof window !== "undefined"
      ? browserHandoff(`${FROZEN_ORIGIN}${enrolPath(role)}`, navigator.userAgent)
      : null;

  return (
    <div className="space-y-4">
      <div>
        <Eyebrow>Enrol · testnet device test</Eyebrow>
        <h1 className="mt-1 text-3xl font-extrabold">Enrol this phone</h1>
        <p className="mt-2 text-base text-black/70">
          Fingerprint/PIN passkey first, PIN fallback if the phone cannot. This proves the phone
          only — no account is funded and no money moves.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Role">
        {(Object.keys(ROLE_LABEL) as AuthRole[]).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRole(r)}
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
        {error ? <p className="mt-2 text-sm font-semibold text-clay" role="alert">{error}</p> : null}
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
          <button type="button" onClick={clearTest} className="text-clay">Clear test enrolment</button>
        </div>
      </Card>
    </div>
  );
}
