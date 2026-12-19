"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { StrKey } from "@stellar/stellar-sdk";
import { Badge, Button, Card, Eyebrow, Field, inputClass } from "@/components/ui";
import { BusyOverlay } from "@/components/busy-overlay";
import {
  deviceKeyStorageKey,
  FROZEN_ORIGIN,
  FROZEN_RP_ID,
  originVerdict,
  passkeyStorageKey,
} from "@/lib/auth/enrol-surface";
import {
  base64UrlToBytes,
  buildRegistrationOptions,
  bytesToBase64Url,
  checkClientData,
  enrolPasskey,
  type AuthRole,
} from "@/lib/auth/passkey";
import {
  enrolDeviceKey,
  unlockDeviceKey,
  validatePin,
  type DeviceKeyRecord,
} from "@/lib/auth/device-key";
import {
  passkeyAuthDigestSigner,
  passkeyIdentityFromRegistration,
  pinAuthDigestSigner,
} from "@/lib/auth/signer-identity";
import {
  buildAdminEnvelope,
  buildPaymentEnvelope,
  buildSellerTrustlineEnvelope,
  tokenBalance,
  type AdminAction,
} from "@/lib/testnet/chain-client";
import { NETWORK, type SignerIdentity } from "@/lib/testnet/constants";
import { householdNextStep } from "@/lib/testnet/next-step";
import { plainChainError } from "@/lib/testnet/seller-readiness";
import {
  buildPaymentReceipt,
  isReceiptForActor,
  LEGACY_PAYMENT_RECEIPT_STORAGE_PREFIX,
  type PaymentReceipt,
} from "@/lib/testnet/payment-receipt";
import { probeAmountStroops, PROBE_REFUSAL_CODE } from "@/lib/testnet/probes";

type Role = AuthRole;
type Bundle = {
  household: {
    id: string;
    chainStatus: string;
    smartAccount: string | null;
    capStroops: string | null;
    deployTxHash: string | null;
    fundTxHash: string | null;
  };
  members: Array<{
    id: string;
    role: Role;
    firstName: string;
    status: string;
    signerKind: SignerIdentity["kind"] | null;
    signerPublicKey: string | null;
    credentialId: string | null;
  }>;
  sellers: Array<{
    id: string;
    displayName: string;
    status: string;
    claimAddress: string | null;
    signerKind: SignerIdentity["kind"] | null;
    signerPublicKey: string | null;
    credentialId: string | null;
    trustlineReady?: boolean | null;
  }>;
  invites: Array<{
    id: string;
    role: string;
    status: string;
    memberId?: string | null;
    sellerId?: string | null;
    expiresAt?: string | null;
  }>;
  activity?: { paymentCount: number; refusalCount: number };
};
type HouseholdData = {
  actor: { householdId: string; actorId: string; role: Role };
  sessions?: Array<{ householdId: string; actorId: string; role: Role }>;
  bundle: Bundle;
  relayerPublicKey: string | null;
  probeDestination?: string | null;
  householdBalanceStroops?: string | null;
  deposit?: {
    depositAddress: string;
    assetCode: string;
    assetIssuer: string;
    suggestedDailyCapUsdc: string;
    note: string;
  } | null;
};
type SavedInvite = {
  inviteId: string;
  role: "spender" | "seller";
  firstName: string;
  link: string;
  createdAtMs: number;
};
type SwitchTarget = {
  actorId: string;
  role: Role;
  name: string;
  status: string;
  signerKind: SignerIdentity["kind"] | null;
  signerPublicKey: string | null;
  credentialId: string | null;
};
type Banner = {
  kind: "success" | "error" | "info";
  title: string;
  detail: string;
  hash?: string;
  lines?: string[];
  nextStep?: string;
};
type ScopedBanner = {
  householdId: string;
  actorId: string;
  role: Role;
  banner: Banner;
};

function clearLegacyReceiptStorage() {
  // Receipts from earlier builds were persisted per household and followed
  // every role on the phone. They are transient now: delete, never read.
  for (const storage of [window.localStorage, window.sessionStorage]) {
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(LEGACY_PAYMENT_RECEIPT_STORAGE_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
  }
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new Error(data.message ?? `request failed (${response.status})`);
  return data;
}

function usdcToStroops(value: string): bigint {
  const match = value.trim().match(/^(\d+)(?:\.(\d{1,7}))?$/);
  if (!match) throw new Error("Enter an amount like 1 or 0.5 test dollars.");
  const stroops = BigInt(match[1]) * 10_000_000n + BigInt((match[2] ?? "").padEnd(7, "0") || "0");
  if (stroops <= 0n) throw new Error("amount must be above zero");
  return stroops;
}

function formatUsdc(stroops: bigint | string | null | undefined): string {
  if (stroops === null || stroops === undefined) return "—";
  const value = BigInt(stroops);
  const whole = value / 10_000_000n;
  const fraction = (value % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  const naira = Math.round((Number(value) / 10_000_000) * 1500);
  return `${whole}${fraction ? `.${fraction}` : ""} test dollars (≈ ₦${naira.toLocaleString("en-NG")} example rate)`;
}

function short(value: string | null | undefined): string {
  if (!value) return "not yet";
  return value.length > 22 ? `${value.slice(0, 10)}…${value.slice(-8)}` : value;
}

function savedInvitesKey(householdId: string): string {
  return `houserules.testnet.invites.${householdId}`;
}

function readSavedInvites(householdId: string): SavedInvite[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(savedInvitesKey(householdId)) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedInvite =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as SavedInvite).inviteId === "string" &&
        ((item as SavedInvite).role === "spender" || (item as SavedInvite).role === "seller") &&
        typeof (item as SavedInvite).firstName === "string" &&
        typeof (item as SavedInvite).link === "string",
    );
  } catch {
    return [];
  }
}

function writeSavedInvites(householdId: string, invites: SavedInvite[]) {
  window.localStorage.setItem(savedInvitesKey(householdId), JSON.stringify(invites.slice(-8)));
}

async function ensureSigner(role: Role, method: "passkey" | "pin", pin: string): Promise<SignerIdentity> {
  if (method === "pin") {
    const raw = window.localStorage.getItem(deviceKeyStorageKey(role));
    if (raw) {
      const record = JSON.parse(raw) as DeviceKeyRecord;
      return { kind: "pin-ed25519", publicKey: record.publicKey };
    }
    const verdict = validatePin(pin);
    if (!verdict.ok) throw new Error(verdict.reason);
    const record = await enrolDeviceKey({ pin });
    window.localStorage.setItem(deviceKeyStorageKey(role), JSON.stringify(record));
    return { kind: "pin-ed25519", publicKey: record.publicKey };
  }

  const verdict = originVerdict(window.location.hostname);
  if (verdict.kind === "blocked") throw new Error(verdict.reason);
  const raw = window.localStorage.getItem(passkeyStorageKey(role));
  if (raw) {
    const stored = JSON.parse(raw) as { credentialId: string; publicKey?: string };
    if (stored.publicKey) {
      return { kind: "passkey", publicKey: stored.publicKey, credentialId: stored.credentialId };
    }
  }
  const challengeResponse = await fetch("/api/auth/challenge", { cache: "no-store" });
  const challengeBody = (await challengeResponse.json()) as { challenge?: string };
  if (!challengeBody.challenge) throw new Error("challenge request failed");
  const challenge = base64UrlToBytes(challengeBody.challenge);
  const userHandle = crypto.getRandomValues(new Uint8Array(16));
  const options = buildRegistrationOptions({
    rpId: verdict.rpId,
    rpName: "HouseRules",
    userHandle,
    userDisplayName: `HouseRules ${role}`,
    challenge,
  });
  const credential = (await enrolPasskey({
    credentials: {
      create: (opts) =>
        navigator.credentials.create(opts as unknown as CredentialCreationOptions),
      get: (opts) => navigator.credentials.get(opts as unknown as CredentialRequestOptions),
    },
    userAgent: navigator.userAgent,
    options,
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("Fingerprint setup did not finish on this phone.");
  const response = credential.response as AuthenticatorAttestationResponse;
  const checked = checkClientData(new Uint8Array(response.clientDataJSON), {
    type: "webauthn.create",
    challenge,
    origin: window.location.origin,
  });
  if (!checked.ok) throw new Error(`Fingerprint check failed: ${checked.reason}`);
  const identity = await passkeyIdentityFromRegistration(credential);
  window.localStorage.setItem(
    passkeyStorageKey(role),
    JSON.stringify({
      credentialId: identity.credentialId,
      userHandle: bytesToBase64Url(userHandle),
      createdAtMs: Date.now(),
      publicKey: identity.publicKey,
    }),
  );
  return identity;
}

async function authSigner(role: Role, identity: SignerIdentity, pin: string) {
  if (identity.kind === "passkey") {
    const verdict = originVerdict(window.location.hostname);
    if (verdict.kind === "blocked") throw new Error(verdict.reason);
    return passkeyAuthDigestSigner({
      identity,
      rpId: verdict.rpId,
      origin: window.location.origin,
    });
  }
  const raw = window.localStorage.getItem(deviceKeyStorageKey(role));
  if (!raw) throw new Error("Your PIN is not set up on this phone. Open your invite on the phone you set up.");
  const unlocked = await unlockDeviceKey({ record: JSON.parse(raw) as DeviceKeyRecord, pin });
  return pinAuthDigestSigner({ identity, sign: unlocked.sign });
}

function identityFromRow(row: {
  signerKind: SignerIdentity["kind"] | null;
  signerPublicKey: string | null;
  credentialId: string | null;
}): SignerIdentity {
  if (!row.signerKind || !row.signerPublicKey) throw new Error("This person has not finished phone setup yet.");
  return {
    kind: row.signerKind,
    publicKey: row.signerPublicKey,
    ...(row.credentialId ? { credentialId: row.credentialId } : {}),
  };
}

function BannerView({
  banner,
  onDismiss,
  dismissLabel = "Dismiss",
}: {
  banner: Banner | null;
  onDismiss?: () => void;
  dismissLabel?: string;
}) {
  if (!banner) return null;
  return (
    <div
      role={banner.kind === "error" ? "alert" : "status"}
      className={`rounded-[22px] border-2 px-[18px] py-[22px] [animation:screen-in_.3s_ease_both] ${
        banner.kind === "success"
          ? "border-pine bg-mint text-pine-dark"
          : banner.kind === "error"
            ? "border-clay bg-clay-soft text-clay"
            : "border-line bg-card text-ink"
      }`}
    >
      <p className="text-xl font-extrabold">{banner.title}</p>
      <p className="mt-1 text-sm font-semibold">{banner.detail}</p>
      {banner.lines?.length ? (
        <ul className="mt-2 space-y-1 text-sm font-semibold">
          {banner.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      {banner.nextStep ? <p className="mt-2 text-sm font-extrabold">{banner.nextStep}</p> : null}
      {banner.hash ? (
        <a
          className="mt-2 block break-all text-sm font-bold underline"
          href={`${NETWORK.explorerBase}/tx/${banner.hash}`}
          target="_blank"
          rel="noreferrer"
        >
          View public receipt {short(banner.hash)}
        </a>
      ) : null}
      {onDismiss ? (
        <button
          type="button"
          className="mt-3 text-sm font-extrabold underline"
          onClick={onDismiss}
        >
          {dismissLabel}
        </button>
      ) : null}
    </div>
  );
}

function TestnetLabel() {
  if (NETWORK.name === "mainnet") {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-line bg-card/80 px-3 py-2 text-xs font-medium text-muted"><span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber" />
        Real USDC on Stellar mainnet. A receipt proves the on-chain payment; naira bank/OPay credit is a separate step and is never claimed from a hash.
      </p>
    );
  }
  return (
    <p className="flex items-center gap-2 rounded-xl border border-line bg-card/80 px-3 py-2 text-xs font-medium text-muted"><span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber" />
      Test preview only: test dollars, no real money, and no naira bank/OPay credit is claimed.
    </p>
  );
}

function PinField({
  id,
  label,
  hint,
  pin,
  setPin,
  disabled = false,
}: {
  id: string;
  label: string;
  hint: string;
  pin: string;
  setPin: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <Field id={id} label={label} hint={hint}>
      <input
        id={id}
        className={inputClass}
        inputMode="numeric"
        type="password"
        autoComplete="off"
        disabled={disabled}
        value={pin}
        onChange={(event) => setPin(event.target.value)}
      />
    </Field>
  );
}

function RoleSwitcher({
  data,
  busy,
  pin,
  setPin,
  onSwitch,
  onRecover,
}: {
  data: HouseholdData;
  busy: boolean;
  pin: string;
  setPin: (value: string) => void;
  onSwitch: (target: SwitchTarget) => void;
  onRecover: (target: SwitchTarget) => void;
}) {
  const targets: SwitchTarget[] = [
    ...data.bundle.members
      .filter((member) => member.signerKind && member.status === "active")
      .map((member) => ({
        actorId: member.id,
        role: member.role,
        name: member.firstName,
        status: member.status,
        signerKind: member.signerKind,
        signerPublicKey: member.signerPublicKey,
        credentialId: member.credentialId,
      })),
    ...data.bundle.sellers
      .filter((seller) => seller.signerKind && seller.claimAddress)
      .map((seller) => ({
        actorId: seller.id,
        role: "seller" as const,
        name: seller.displayName,
        status: seller.status,
        signerKind: seller.signerKind,
        signerPublicKey: seller.signerPublicKey,
        credentialId: seller.credentialId,
      })),
  ];
  const saved = new Set(
    (data.sessions ?? []).map((session) => `${session.role}:${session.actorId}`),
  );
  const [recoveryTarget, setRecoveryTarget] = useState<SwitchTarget | null>(null);
  const activeRecoveryTarget =
    recoveryTarget &&
    !(recoveryTarget.actorId === data.actor.actorId && recoveryTarget.role === data.actor.role) &&
    !saved.has(`${recoveryTarget.role}:${recoveryTarget.actorId}`)
      ? recoveryTarget
      : null;

  return (
    <Card>
      <div id="role-switcher">
      <h2 className="text-[17px] font-extrabold leading-[1.2]">Switch role on this phone</h2>
      <p className="mt-1 text-sm text-muted">
        Same-phone rehearsal only. Switching clears any PIN typed for the previous role.
      </p>
      <div className="mt-3 space-y-2">
        {targets.map((target) => {
          const current = target.actorId === data.actor.actorId && target.role === data.actor.role;
          const hasSession = saved.has(`${target.role}:${target.actorId}`);
          return (
            <div key={`${target.role}:${target.actorId}`} className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold">
                {target.name} · {target.role}
                {current ? " · current" : hasSession ? "" : " · recovery needed"}
              </span>
              <Button
                variant={current ? "ghost" : "primary"}
                disabled={busy || current}
                onClick={() => {
                  setPin("");
                  if (hasSession) {
                    setRecoveryTarget(null);
                    onSwitch(target);
                  } else if (target.signerKind === "pin-ed25519") {
                    setRecoveryTarget(target);
                  } else {
                    setRecoveryTarget(null);
                    onRecover(target);
                  }
                }}
              >
                {current ? "Current" : hasSession ? `Switch to ${target.role}` : `Recover ${target.role}`}
              </Button>
            </div>
          );
        })}
      </div>
      {activeRecoveryTarget ? (
        <div className="mt-4 space-y-[14px] rounded-2xl bg-black/5 p-4">
          <p className="text-sm font-bold">
            Recover {activeRecoveryTarget.name} · {activeRecoveryTarget.role}
          </p>
          <PinField
            id="recovery-pin"
            label={`${activeRecoveryTarget.role} PIN`}
            hint={`Enter ${activeRecoveryTarget.name}'s ${activeRecoveryTarget.role} PIN. It clears after recovery or if you cancel.`}
            pin={pin}
            setPin={setPin}
            disabled={busy}
          />
          <Button className="w-full" disabled={busy || !pin} onClick={() => onRecover(activeRecoveryTarget)}>
            Recover {activeRecoveryTarget.role}
          </Button>
          <Button
            variant="ghost"
            className="w-full"
            disabled={busy}
            onClick={() => {
              setPin("");
              setRecoveryTarget(null);
            }}
          >
            Cancel recovery
          </Button>
        </div>
      ) : null}
      </div>
    </Card>
  );
}

function SpenderPaymentCard({
  approvedSellers,
  sellerId,
  setSellerId,
  amount,
  setAmount,
  busy,
  smartAccount,
  capStroops,
  spenderName,
  needsPin,
  pin,
  setPin,
  onPay,
}: {
  approvedSellers: Bundle["sellers"];
  sellerId: string;
  setSellerId: (value: string) => void;
  amount: string;
  setAmount: (value: string) => void;
  busy: boolean;
  smartAccount: string | null;
  capStroops: string | null;
  spenderName: string;
  needsPin: boolean;
  pin: string;
  setPin: (value: string) => void;
  onPay: (purpose: "payment" | "recorded_refusal", probe?: "unapproved" | "over-cap") => void;
}) {
  const selectedSeller = approvedSellers.find((seller) => seller.id === sellerId);
  const trustlineBlocked = selectedSeller?.trustlineReady === false;
  return (
    <Card>
      <div id="pay-approved-seller" className="scroll-mt-24">
        <h2 className="text-[17px] font-extrabold leading-[1.2]">Pay a seller</h2>
        <p className="mt-1 text-sm text-muted">
          Choose the seller and amount first. Enter your PIN last, just before you confirm.
        </p>
        <div className="mt-3 space-y-[14px]">
          <Field id="seller" label="1. Approved seller">
            <select id="seller" className={inputClass} disabled={busy} value={sellerId} onChange={(e) => setSellerId(e.target.value)}>
              <option value="">Choose seller</option>
              {approvedSellers.map((seller) => (
                <option key={seller.id} value={seller.id}>{seller.displayName}{seller.trustlineReady === false ? " — not ready to receive" : ""}</option>
              ))}
            </select>
          </Field>
          {approvedSellers.length === 0 ? (
            <p role="alert" className="rounded-2xl border-2 border-clay bg-clay-soft px-4 py-3 text-sm font-bold text-clay">
              No approved seller yet. Switch to payer and invite a seller first.
            </p>
          ) : null}
          <Field
            id="amount"
            label="2. Amount (test dollars)"
            hint={`Daily cap: ${formatUsdc(capStroops)}. Amount must be above zero and within cap.`}
          >
            <input id="amount" className={inputClass} inputMode="decimal" disabled={busy} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          {trustlineBlocked ? (
            <p role="alert" className="rounded-2xl border-2 border-clay bg-clay-soft px-4 py-3 text-sm font-bold text-clay">
              {selectedSeller?.displayName} is not ready to receive yet, so payment is paused here. Switch to the seller and tap “Make ready to receive” first. No money has moved.
            </p>
          ) : null}
          {needsPin ? (
            <PinField
              id="spender-pin"
              label="3. Spender PIN"
              hint={`Enter ${spenderName}'s spender PIN last. It clears after you confirm and when you switch role.`}
              pin={pin}
              setPin={setPin}
              disabled={busy}
            />
          ) : (
            <p className="rounded-2xl bg-black/5 px-4 py-3 text-sm font-semibold">
              3. Approve with your fingerprint when this phone prompts you.
            </p>
          )}
          <Button className="w-full" disabled={busy || !sellerId || !smartAccount || trustlineBlocked || (needsPin && !pin)} onClick={() => onPay("payment")}>
            4. Confirm payment
          </Button>
          <p className="pt-2 text-sm font-extrabold">Optional rule checks</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" disabled={busy || !smartAccount || (needsPin && !pin)} onClick={() => onPay("recorded_refusal", "unapproved")}>
              Check unapproved seller
            </Button>
            <Button variant="ghost" disabled={busy || !sellerId || !smartAccount || trustlineBlocked || (needsPin && !pin)} onClick={() => onPay("recorded_refusal", "over-cap")}>
              Check over-cap payment
            </Button>
          </div>
          <p className="text-sm text-muted">
            Optional: try a payment the rules must refuse and keep the public receipt. Amounts are fixed. Enter your PIN again before each check. Example refusals elsewhere have no public receipt.
          </p>
        </div>
      </div>
    </Card>
  );
}

export function TestnetFlow() {
  const [data, setData] = useState<HouseholdData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyLabel, setBusyLabel] = useState<string | null>(
    "Checking your household…",
  );
  const busy = busyLabel !== null;
  const [scopedBanner, setScopedBanner] = useState<ScopedBanner | null>(null);
  // Only before any household/actor exists (create-household errors).
  const [preHouseholdBanner, setPreHouseholdBanner] = useState<Banner | null>(null);
  const [paymentReceipt, setPaymentReceipt] = useState<PaymentReceipt | null>(null);
  const [firstName, setFirstName] = useState("");
  const [cap, setCap] = useState("2");
  const [pilotCode, setPilotCode] = useState("");
  const [method, setMethod] = useState<"passkey" | "pin">("passkey");
  const [pin, setPin] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<"spender" | "seller">("spender");
  const [savedInvites, setSavedInvites] = useState<SavedInvite[]>([]);
  const [sellerId, setSellerId] = useState("");
  const [amount, setAmount] = useState("0.5");
  const [accountBalance, setAccountBalance] = useState<bigint | null>(null);
  const [sellerBalance, setSellerBalance] = useState<bigint | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const applyData = useCallback((next: HouseholdData) => {
    setData((current) => ({
      ...next,
      relayerPublicKey: next.relayerPublicKey ?? current?.relayerPublicKey ?? null,
      probeDestination: next.probeDestination ?? current?.probeDestination ?? null,
    }));
    // A receipt belongs to the actor who just acted, in this page session
    // only. Any actor change (switch/recover/refresh load for another role)
    // clears it; it is never restored from storage.
    setPaymentReceipt((current) => (isReceiptForActor(current, next.actor) ? current : null));
    setPreHouseholdBanner(null);
    setScopedBanner((current) =>
      current &&
      current.householdId === next.actor.householdId &&
      current.actorId === next.actor.actorId &&
      current.role === next.actor.role
        ? current
        : null,
    );
    const approvedSellers = next.bundle.sellers.filter((seller) => seller.status === "approved");
    setSellerId((current) =>
      approvedSellers.some((seller) => seller.id === current)
        ? current
        : (approvedSellers[0]?.id ?? ""),
    );
    const pendingInvites = new Map(
      next.bundle.invites
        .filter(
          (invite) =>
            invite.status === "pending" &&
            (!invite.expiresAt || new Date(invite.expiresAt).getTime() > Date.now()),
        )
        .map((invite) => [invite.id, invite]),
    );
    const restored = readSavedInvites(next.actor.householdId).filter((invite) => {
      const pending = pendingInvites.get(invite.inviteId);
      if (!pending) return false;
      // A stale duplicate invite must disappear once that person has joined.
      if (invite.role === "spender") {
        const member = next.bundle.members.find((row) => row.id === pending.memberId);
        return member?.status === "invited";
      }
      const seller = next.bundle.sellers.find((row) => row.id === pending.sellerId);
      return Boolean(seller && seller.status !== "approved" && !seller.claimAddress);
    });
    // Prune accepted/expired tokens from this phone instead of merely hiding them.
    writeSavedInvites(next.actor.householdId, restored);
    setSavedInvites(restored);
    const spender = next.bundle.members.find((member) => member.role === "spender");
    if (next.actor.role === "payer" && spender?.status === "active" && next.bundle.sellers.length === 0) {
      setInviteRole("seller");
    }
  }, []);

  const load = useCallback(
    async (preserveData = false): Promise<HouseholdData | null> => {
      try {
        const next = await api<HouseholdData>("/api/household/household");
        applyData(next);
        return next;
      } catch {
        if (!preserveData) setData(null);
        return null;
      } finally {
        setLoading(false);
      }
    },
    [applyData],
  );

  useEffect(() => {
    clearLegacyReceiptStorage();
  }, []);

  useEffect(() => {
    let cancelled = false;
    api<HouseholdData>("/api/household/household")
      .then((next) => {
        if (!cancelled) applyData(next);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setBusyLabel(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [applyData]);

  useEffect(() => {
    const account = data?.bundle.household.smartAccount;
    if (account) void tokenBalance(account).then(setAccountBalance).catch(() => setAccountBalance(null));
    const seller =
      data?.actor.role === "seller"
        ? data.bundle.sellers.find((candidate) => candidate.id === data.actor.actorId)
        : data?.bundle.sellers.find((candidate) => candidate.id === sellerId);
    if (seller?.claimAddress) {
      void tokenBalance(seller.claimAddress).then(setSellerBalance).catch(() => setSellerBalance(null));
    }
  }, [data, sellerId]);

  const actorRow = useMemo(() => {
    if (!data) return null;
    return data.actor.role === "seller"
      ? data.bundle.sellers.find((seller) => seller.id === data.actor.actorId)
      : data.bundle.members.find((member) => member.id === data.actor.actorId);
  }, [data]);

  function dismissPaymentReceipt() {
    setPaymentReceipt(null);
  }

  function dismissBanner() {
    setScopedBanner(null);
  }

  function clearConfirmations() {
    setPaymentReceipt(null);
    setScopedBanner(null);
    setPreHouseholdBanner(null);
  }

  async function run(title: string, action: () => Promise<Banner | null>) {
    // Every new action replaces the previous confirmation. Nothing from an
    // earlier action, role, or page load may linger into this one.
    clearConfirmations();
    setBusyLabel(title);
    const actorAtStart = data?.actor ?? null;
    if (!actorAtStart) {
      setPreHouseholdBanner({
        kind: "info",
        title,
        detail: "Approve on this phone if prompted, then wait here.",
      });
    }
    if (actorAtStart) {
      setScopedBanner({
        ...actorAtStart,
        banner: { kind: "info", title, detail: "Approve on this phone if prompted, then wait here." },
      });
    }
    try {
      const result = await action();
      const next = await load(true);
      const actor = next?.actor ?? actorAtStart;
      // Scope the confirmation to whoever acted (after a switch/recover or
      // household creation that is the newly loaded actor). Pause/resume/
      // revoke therefore confirm to the payer only.
      setScopedBanner(result && actor ? { ...actor, banner: result } : null);
      if (!actor) setPreHouseholdBanner(result);
    } catch (error) {
      const actor = data?.actor ?? actorAtStart;
      setScopedBanner(
        actor
          ? {
              ...actor,
              banner: {
                kind: "error",
                title: "✕ Not done",
                detail: plainChainError(
                  error instanceof Error ? error.message : "Something failed. Nothing was hidden.",
                ),
              },
            }
          : null,
      );
      if (!actor) {
        setPreHouseholdBanner({
          kind: "error",
          title: "✕ Not done",
          detail: plainChainError(
            error instanceof Error ? error.message : "Something failed. Nothing was hidden.",
          ),
        });
      }
    } finally {
      setPin("");
      setConfirmRevoke(false);
      setBusyLabel(null);
    }
  }

  async function copyInvite(link: string) {
    clearConfirmations();
    setBusyLabel("Copying invite link…");
    try {
      await navigator.clipboard.writeText(link);
      if (data) {
        setScopedBanner({
          ...data.actor,
          banner: {
            kind: "success",
            title: "✓ Invite link copied",
            detail: "Paste it to the invited person. It is single-use and expires in 72 hours.",
          },
        });
      }
    } catch {
      if (data) {
        setScopedBanner({
          ...data.actor,
          banner: {
            kind: "error",
            title: "✕ Could not copy invite link",
            detail: "Tap copy again. Nothing was sent.",
          },
        });
      }
    } finally {
      setBusyLabel(null);
    }
  }

  async function refreshHousehold() {
    clearConfirmations();
    setBusyLabel("Refreshing household…");
    try {
      const next = await load(true);
      if (!next && data) {
        setScopedBanner({
          ...data.actor,
          banner: {
            kind: "error",
            title: "✕ Could not refresh household",
            detail: "Your current household screen is unchanged. Check connection and try again.",
          },
        });
      }
    } finally {
      setBusyLabel(null);
    }
  }

  async function createHousehold() {
    await run("Creating household…", async () => {
      const signer = await ensureSigner("payer", method, pin);
      await api("/api/household/households", {
        firstName,
        capStroops: usdcToStroops(cap).toString(),
        signer,
        ...(pilotCode.trim() ? { pilotCode: pilotCode.trim() } : {}),
      });
      return {
        kind: "success",
        title: "✓ Household created",
        detail: "Next: invite the spender, then invite a seller. Then switch on the household account.",
      };
    });
  }

  async function createInvite() {
    await run("Creating invite…", async () => {
      const result = await api<{
        inviteId: string;
        role: "spender" | "seller";
        firstName: string;
        invitePath: string;
      }>("/api/household/invites", {
        role: inviteRole,
        firstName: inviteName,
      });
      const link = `${window.location.origin}${result.invitePath}`;
      if (data) {
        const saved = [
          ...readSavedInvites(data.actor.householdId).filter((invite) => invite.inviteId !== result.inviteId),
          {
            inviteId: result.inviteId,
            role: result.role,
            firstName: result.firstName,
            link,
            createdAtMs: Date.now(),
          },
        ];
        writeSavedInvites(data.actor.householdId, saved);
        setSavedInvites(saved);
      }
      return {
        kind: "success",
        title: `✓ ${inviteRole} invite ready`,
        detail: "Use the copy button below to send it. The link itself stays hidden and expires in 72 hours.",
      };
    });
  }

  async function switchRole(target: SwitchTarget) {
    clearConfirmations();
    setPin("");
    setConfirmRevoke(false);
    await run(`Switching to ${target.role}…`, async () => {
      const next = await api<HouseholdData>("/api/household/session/switch", {
        actorId: target.actorId,
        role: target.role,
      });
      applyData(next);
      return null;
    });
  }

  async function recoverRole(target: SwitchTarget) {
    clearConfirmations();
    await run(`Recovering ${target.role} session…`, async () => {
      const identity = identityFromRow(target);
      const challenge = await api<{ digest: string; signerKind: SignerIdentity["kind"] }>(
        "/api/household/session/challenge",
        { actorId: target.actorId, role: target.role },
      );
      const digest = base64UrlToBytes(challenge.digest);
      let proof: unknown;
      if (identity.kind === "pin-ed25519") {
        const raw = window.localStorage.getItem(deviceKeyStorageKey(target.role));
        if (!raw) throw new Error(`${target.role} PIN key is not on this phone`);
        const unlocked = await unlockDeviceKey({ record: JSON.parse(raw) as DeviceKeyRecord, pin });
        proof = {
          kind: "pin-ed25519",
          signature: bytesToBase64Url(await unlocked.sign(digest)),
        };
      } else {
        const verdict = originVerdict(window.location.hostname);
        if (verdict.kind === "blocked") throw new Error(verdict.reason);
        const credential = (await navigator.credentials.get({
          publicKey: {
            challenge: Buffer.from(digest),
            rpId: verdict.rpId,
            userVerification: "required",
            timeout: 60_000,
            allowCredentials: [
              {
                type: "public-key",
                id: Buffer.from(base64UrlToBytes(identity.credentialId as string)),
                transports: ["internal"],
              },
            ],
          },
        })) as PublicKeyCredential | null;
        if (!credential) throw new Error("Fingerprint approval did not finish.");
        const response = credential.response as AuthenticatorAssertionResponse;
        proof = {
          kind: "passkey",
          credentialId: identity.credentialId,
          authenticatorData: bytesToBase64Url(new Uint8Array(response.authenticatorData)),
          clientDataJSON: bytesToBase64Url(new Uint8Array(response.clientDataJSON)),
          signature: bytesToBase64Url(new Uint8Array(response.signature)),
        };
      }
      const next = await api<HouseholdData>("/api/household/session/recover", {
        actorId: target.actorId,
        role: target.role,
        proof,
      });
      applyData(next);
      return null;
    });
  }

  function targetForRole(role: Role): SwitchTarget | null {
    if (!data) return null;
    if (role === "seller") {
      const seller = data.bundle.sellers.find((row) => row.signerKind && row.claimAddress);
      return seller
        ? {
            actorId: seller.id,
            role,
            name: seller.displayName,
            status: seller.status,
            signerKind: seller.signerKind,
            signerPublicKey: seller.signerPublicKey,
            credentialId: seller.credentialId,
          }
        : null;
    }
    const member = data.bundle.members.find((row) => row.role === role && row.signerKind);
    return member
      ? {
          actorId: member.id,
          role,
          name: member.firstName,
          status: member.status,
          signerKind: member.signerKind,
          signerPublicKey: member.signerPublicKey,
          credentialId: member.credentialId,
        }
      : null;
  }

  async function activate() {
    await run("Setting up household account…", async () => {
      const result = await api<{
        smartAccount: string;
        deployTxHash: string | null;
        deposit?: { depositAddress: string; note: string } | null;
      }>("/api/household/activate", {});
      return {
        kind: "success",
        title: "✓ Ruled account active",
        detail: `Household ${short(result.smartAccount)} is ready. Fund it with your own USDC: send to ${result.deposit?.depositAddress ?? result.smartAccount}. HouseRules never holds your float.`,
        hash: result.deployTxHash ?? undefined,
      };
    });
  }

  async function admin(action: AdminAction, seller?: Bundle["sellers"][number]) {
    if (!data?.bundle.household.smartAccount || !data.relayerPublicKey || !actorRow) return;
    await run(`Signing ${action}…`, async () => {
      const spender = data.bundle.members.find((member) => member.role === "spender");
      const envelope = await buildAdminEnvelope({
        relayerPublicKey: data.relayerPublicKey as string,
        account: data.bundle.household.smartAccount as string,
        action,
        signer: await authSigner("payer", identityFromRow(actorRow), pin),
        spenderIdentity: spender ? identityFromRow(spender) : undefined,
        sellerAddress: seller?.claimAddress ?? undefined,
      });
      const result = await api<{ txHash: string }>("/api/household/admin", {
        action,
        sellerId: seller?.id,
        signedEnvelopeXdr: envelope,
      });
      const actionLabel =
        action === "pause" ? "Pause" : action === "resume" ? "Resume" : action === "revoke" ? "Revoke" : action === "add-seller" ? "Seller approved" : "Seller removed";
      return {
        kind: "success",
        title: `✓ ${actionLabel} confirmed on ${NETWORK.name}`,
        detail: "You authorised this change. The network fee was covered for you.",
        hash: result.txHash,
      };
    });
  }

  async function pay(purpose: "payment" | "recorded_refusal", probe?: "unapproved" | "over-cap") {
    if (!data?.bundle.household.smartAccount || !data.relayerPublicKey || !actorRow) return;
    await run(purpose === "payment" ? "Signing payment…" : "Recording refusal…", async () => {
      const seller = data.bundle.sellers.find((candidate) => candidate.id === sellerId);
      const capStroops = BigInt(data.bundle.household.capStroops ?? "0");
      // Probes ignore the typed amount: unapproved tries a fixed 0.1 to
      // the controlled test account; over-cap tries cap + 0.1 to seller.
      const amountStroops = probe ? probeAmountStroops(probe, capStroops) : usdcToStroops(amount);
      const destination =
        probe === "unapproved" ? data.probeDestination : seller?.claimAddress;
      if (!destination) {
        throw new Error(probe === "unapproved"
          ? "controlled test account is not ready yet — refresh and try again"
          : "choose an approved seller first");
      }
      const envelope = await buildPaymentEnvelope({
        relayerPublicKey: data.relayerPublicKey as string,
        account: data.bundle.household.smartAccount as string,
        seller: destination,
        amountStroops,
        signer: await authSigner("spender", identityFromRow(actorRow), pin),
        submitRefusal: purpose === "recorded_refusal",
      });
      const result = await api<{
        status: string;
        txHash: string;
        refusal?: { title: string; code: number } | null;
        proof?: unknown;
        proofArchived?: boolean;
        proofIssues?: string[];
      }>("/api/household/payment", {
        sellerId: probe === "unapproved" ? undefined : seller?.id,
        destination: probe === "unapproved" ? destination : undefined,
        amountStroops: amountStroops.toString(),
        idempotencyKey: `hr_${crypto.randomUUID().replaceAll("-", "")}`,
        purpose,
        probe,
        expectedRefusalCode: probe ? PROBE_REFUSAL_CODE[probe] : undefined,
        signedEnvelopeXdr: envelope,
      });
      const [ruledBalance, sellerClaimBalance] = await Promise.all([
        tokenBalance(data.bundle.household.smartAccount as string).catch(() => null),
        probe !== "unapproved" && seller?.claimAddress
          ? tokenBalance(seller.claimAddress).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (ruledBalance !== null) setAccountBalance(ruledBalance);
      if (sellerClaimBalance !== null) setSellerBalance(sellerClaimBalance);
      const receipt = buildPaymentReceipt({
        householdId: data.actor.householdId,
        actorId: data.actor.actorId,
        role: data.actor.role,
        status: result.status,
        txHash: result.txHash,
        amountLabel: formatUsdc(amountStroops),
        sellerName: probe === "unapproved" ? "an unapproved test destination" : seller?.displayName ?? "approved seller",
        // Server-decoded refusal only. Never substitute the expected
        // probe code: a submitted failure can fail for another reason
        // (e.g. footprint), and the receipt must not claim otherwise.
        refusal: result.refusal ?? null,
        proofArchived: result.proofArchived === true,
        ruledBalanceLabel: ruledBalance === null ? null : formatUsdc(ruledBalance),
        sellerBalanceLabel:
          probe === "unapproved" || sellerClaimBalance === null ? null : formatUsdc(sellerClaimBalance),
        paymentCountAfter: (data.bundle.activity?.paymentCount ?? 0) + (result.status === "submitted" ? 1 : 0),
      });
      // In-memory only, scoped to this spender. Refresh, role switch, a
      // new action, or Dismiss receipt clears it.
      setPaymentReceipt(receipt);
      window.setTimeout(() => {
        document
          .getElementById("payment-receipt")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 50);
      return null;
    });
  }

  async function sellerTrustline() {
    if (!actorRow || !("claimAddress" in actorRow) || !actorRow.claimAddress) return;
    await run("Making ready to receive…", async () => {
      const raw = window.localStorage.getItem(deviceKeyStorageKey("seller"));
      if (!raw) throw new Error("seller PIN key is not on this phone");
      const unlocked = await unlockDeviceKey({ record: JSON.parse(raw) as DeviceKeyRecord, pin });
      const envelope = await buildSellerTrustlineEnvelope({
        sellerAddress: actorRow.claimAddress as string,
        sign: unlocked.sign,
      });
      const result = await api<{ txHash: string }>("/api/household/seller/trustline", {
        signedEnvelopeXdr: envelope,
      });
      return {
        kind: "success",
        title: "✓ Ready to receive",
        detail: "You can now receive test dollars. This is not naira in a bank or OPay account.",
        hash: result.txHash,
      };
    });
  }

  if (loading) {
    return (
      <>
        <BusyOverlay busy={{ label: busyLabel ?? "Checking your household…" }} />
        <p className="font-semibold">Checking your testnet household…</p>
      </>
    );
  }

  if (!data) {
    return (
      <div className="space-y-[14px]">
        <BusyOverlay
          busy={busyLabel ? { label: busyLabel, detail: "Approve on this phone if prompted. Please wait — do not tap again." } : null}
        />
        <div>
          <p className="text-[15px] font-bold text-muted">Your household · test preview</p>
          <h1 className="mt-1 text-[27px] font-extrabold leading-[1.05]">Set up your household</h1>
          <p className="mt-2 text-muted">
            Start as the payer, invite the spender and seller, then switch on approved sellers and the spending cap.
          </p>
        </div>
        <TestnetLabel />
        <BannerView banner={preHouseholdBanner} onDismiss={() => setPreHouseholdBanner(null)} />
        <Card>
          <div className="space-y-[14px]">
            <Field id="payer-name" label="Payer first name">
              <input id="payer-name" className={inputClass} disabled={busy} placeholder="Your first name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            </Field>
            <Field id="cap" label={NETWORK.name === "mainnet" ? "Daily spending cap (USDC)" : "Daily spending cap (test dollars)"} hint="Tester households: 2-5 USDC/day. Max payment 20 USDC. You fund the household with your own USDC after setup.">
              <input id="cap" className={inputClass} inputMode="decimal" disabled={busy} value={cap} onChange={(e) => setCap(e.target.value)} />
            </Field>
            {NETWORK.name === "mainnet" ? (
              <Field id="pilot-code" label="Pilot code" hint="HouseRules is invite-only for the pilot. Enter the code you were given.">
                <input id="pilot-code" className={inputClass} disabled={busy} value={pilotCode} onChange={(e) => setPilotCode(e.target.value)} />
              </Field>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <Button disabled={busy} variant={method === "passkey" ? "primary" : "ghost"} onClick={() => { setMethod("passkey"); setPin(""); }}>Fingerprint</Button>
              <Button disabled={busy} variant={method === "pin" ? "primary" : "ghost"} onClick={() => { setMethod("pin"); setPin(""); }}>PIN</Button>
            </div>
            {method === "pin" ? (
              <Field id="pin" label="Payer PIN" hint="Choose the payer PIN last: 4–6 digits, not a straight run. Key stays encrypted on this phone.">
                <input id="pin" className={inputClass} inputMode="numeric" type="password" disabled={busy} value={pin} onChange={(e) => setPin(e.target.value)} />
              </Field>
            ) : (
              <p className="text-sm text-muted">Open this page in Chrome on {FROZEN_RP_ID}. Fingerprint setup does not work inside WhatsApp.</p>
            )}
            <Button className="w-full" disabled={busy} onClick={() => void createHousehold()}>
              Create household
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const { bundle, actor } = data;
  const spender = bundle.members.find((member) => member.role === "spender");
  const approvedSellers = bundle.sellers.filter((seller) => seller.status === "approved");
  const ownSeller =
    actor.role === "seller"
      ? bundle.sellers.find((seller) => seller.id === actor.actorId)
      : undefined;
  const needsPin = actorRow?.signerKind === "pin-ed25519" || actor.role === "seller";
  const actorName =
    actorRow && "firstName" in actorRow
      ? actorRow.firstName
      : actorRow && "displayName" in actorRow
        ? actorRow.displayName
        : actor.role;
  const nextStep = householdNextStep({
    actorRole: actor.role,
    smartAccount: bundle.household.smartAccount,
    chainStatus: bundle.household.chainStatus,
    paymentCount: bundle.activity?.paymentCount ?? 0,
    refusalCount: bundle.activity?.refusalCount ?? 0,
    members: bundle.members,
    sellers: bundle.sellers,
  });
  const runNextStep = () => {
    if (nextStep.action === "invite-spender" || nextStep.action === "invite-seller") {
      setInviteRole(nextStep.action === "invite-seller" ? "seller" : "spender");
      document.getElementById("invite-role")?.scrollIntoView({ behavior: "smooth", block: "start" });
      document.getElementById("invite-name")?.focus();
      return;
    }
    if (nextStep.action === "deploy") {
      void activate();
      return;
    }
    if (nextStep.action === "pay") {
      document.getElementById("pay-approved-seller")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (nextStep.action === "resume") {
      document.getElementById("payer-controls")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (nextStep.action === "proof") {
      window.location.href = "/proof";
      return;
    }
    if (nextStep.action === "trustline") {
      document.getElementById("seller-claim")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const role =
      nextStep.action === "switch-payer"
        ? "payer"
        : nextStep.action === "switch-spender"
          ? "spender"
          : nextStep.action === "switch-seller"
            ? "seller"
            : null;
    if (role) {
      const target = targetForRole(role);
      if (!target) return;
      const hasSession = (data.sessions ?? []).some(
        (session) => session.actorId === target.actorId && session.role === target.role,
      );
      if (hasSession) {
        void switchRole(target);
      } else {
        setPin("");
        document.getElementById("role-switcher")?.scrollIntoView({ behavior: "smooth", block: "start" });
        clearConfirmations();
        setScopedBanner({
          ...actor,
          banner: {
            kind: "info",
            title: `Recover ${target.role} on this phone`,
            detail: `Tap Recover ${target.role} below, then enter that role's PIN in the recovery card.`,
          },
        });
      }
    }
  };

  return (
    <div className="space-y-[14px]">
      <BusyOverlay
        busy={busyLabel ? { label: busyLabel, detail: "Approve on this phone if prompted. Please wait — do not tap again." } : null}
      />
      <div>
        <p className="text-[15px] font-bold text-muted">{actorName} · {actor.role} · test preview</p>
        <h1 className="mb-4 mt-1 text-[27px] font-extrabold leading-[1.05]">{actor.role === "seller" ? "Your money" : actor.role === "spender" ? "Pay a seller" : "Your house money"}</h1>
        <p className="mt-2 text-muted">
          <strong>{actorName} · {actor.role}</strong> ·{" "}
          {bundle.household.chainStatus === "paused"
            ? "Payments paused"
            : bundle.household.chainStatus === "revoked"
              ? "Spender access revoked"
              : bundle.household.chainStatus === "active"
                ? "Household active"
                : "Setup in progress"}{" "}
          · daily cap {formatUsdc(bundle.household.capStroops)}
        </p>
      </div>
      <TestnetLabel />
      <BannerView
        banner={
          scopedBanner &&
          scopedBanner.householdId === actor.householdId &&
          scopedBanner.actorId === actor.actorId &&
          scopedBanner.role === actor.role
            ? scopedBanner.banner
            : null
        }
        onDismiss={dismissBanner}
      />
      <div id="payment-receipt">
        <BannerView
          banner={isReceiptForActor(paymentReceipt, actor) ? paymentReceipt : null}
          onDismiss={dismissPaymentReceipt}
          dismissLabel="Dismiss receipt"
        />
      </div>

      <Card className="bg-pine-dark text-white">
        <p className="text-[13.5px] font-bold uppercase tracking-[0.05em] text-lime">
          {actor.role === "seller" ? "Your money · waiting for you" : "House money · you own this money"}
        </p>
        <p className="font-display mt-1 text-[44px] font-extrabold leading-[1.05]">
          {actor.role === "seller"
            ? sellerBalance === null ? "Checking…" : formatUsdc(sellerBalance)
            : accountBalance === null ? "Checking…" : formatUsdc(accountBalance)}
        </p>
        <p className="mt-1 text-[15px] font-semibold leading-[1.45] text-[#e6f4ea]">
          Daily cap {formatUsdc(bundle.household.capStroops)}. Only approved sellers can be paid,
          and anything over the cap is refused automatically.
        </p>
      </Card>

      <Card>
        <h2 className="text-[17px] font-extrabold leading-[1.2]">{nextStep.title}</h2>
        <p className="mt-1 text-sm font-semibold text-muted">{nextStep.detail}</p>
        {nextStep.actionLabel ? (
          <Button className="mt-3 w-full" disabled={busy} onClick={runNextStep}>
            {nextStep.actionLabel}
          </Button>
        ) : null}
      </Card>

      {actor.role === "payer" ? (
        <>
          <Card>
            <div id="invite-role">
            <h2 className="text-[17px] font-extrabold leading-[1.2]">{bundle.household.smartAccount ? "Invite another person" : "Invite spender or seller"}</h2>
            <div className="mt-3 space-y-[14px]">
              <div className="grid grid-cols-2 gap-2">
                <Button disabled={busy} variant={inviteRole === "spender" ? "primary" : "ghost"} onClick={() => setInviteRole("spender")}>Spender</Button>
                <Button disabled={busy} variant={inviteRole === "seller" ? "primary" : "ghost"} onClick={() => setInviteRole("seller")}>Seller</Button>
              </div>
              <Field id="invite-name" label="First name">
                <input id="invite-name" className={inputClass} disabled={busy} value={inviteName} onChange={(e) => setInviteName(e.target.value)} />
              </Field>
              <Button className="w-full" disabled={busy || !inviteName.trim()} onClick={() => void createInvite()}>
                Create invite link
              </Button>
              {savedInvites.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-sm font-extrabold">Pending invites</p>
                  <p className="text-sm text-muted">Links stay hidden. Copy one only to send it to that person.</p>
                  {savedInvites.map((invite) => (
                    <div key={invite.inviteId} className="flex items-center justify-between gap-3 rounded-2xl bg-black/5 p-3">
                      <p className="text-sm font-bold">{invite.firstName} · {invite.role}</p>
                      <Button variant="ghost" disabled={busy} onClick={() => void copyInvite(invite.link)}>
                        Copy invite
                      </Button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
            </div>
          </Card>

          {bundle.household.smartAccount && data.deposit && actor.role === "payer" ? (
            <Card>
              <h2 className="text-[17px] font-extrabold leading-[1.2]">Fund your household</h2>
              <p className="mt-1 text-sm text-muted">{data.deposit.note}</p>
              <p className="mt-2 break-all font-mono text-xs">{data.deposit.depositAddress}</p>
              <p className="mt-1 text-sm text-muted">
                Asset: {data.deposit.assetCode} · issuer {short(data.deposit.assetIssuer)} · balance{" "}
                {data.householdBalanceStroops ? formatUsdc(data.householdBalanceStroops) : "checking…"}
              </p>
            </Card>
          ) : null}

          {!bundle.household.smartAccount ? (
            <Card>
              <div id="household-rules" className="scroll-mt-24">
              <h2 className="text-[17px] font-extrabold leading-[1.2]">Switch on the rules</h2>
              <p className="mt-1 text-sm text-muted">
                Needs an active spender and at least one seller. This switches on the cap and approved sellers. You then fund the household with your own USDC — HouseRules never holds your float. No PIN or fingerprint is needed for this step.
              </p>
              <Button className="mt-3 w-full" disabled={busy || !spender || approvedSellers.length === 0} onClick={() => void activate()}>
                Switch on the rules
              </Button>
              </div>
            </Card>
          ) : (
            <Card>
              <div id="payer-controls" className="scroll-mt-24"><h2 className="text-[17px] font-extrabold leading-[1.2]">Your controls</h2>
              <p className="mt-1 text-sm text-muted">
                Pause stops payments straight away. Resume allows them again. Revoke ends this spender’s access. Enter your PIN last.
              </p>
              {needsPin ? (
                <div className="mt-3">
                  <PinField
                    id="payer-pin"
                    label="Payer PIN"
                    hint={`Enter ${actorName}'s payer PIN last. It clears after you confirm and when you switch role.`}
                    pin={pin}
                    setPin={setPin}
                    disabled={busy}
                  />
                </div>
              ) : (
                <p className="mt-3 rounded-2xl bg-black/5 px-4 py-3 text-sm font-semibold">
                  Approve with your fingerprint when this phone prompts you.
                </p>
              )}
              <div className="mt-3 grid grid-cols-3 gap-2">
                <Button disabled={busy || bundle.household.chainStatus === "paused" || bundle.household.chainStatus === "revoked" || (needsPin && !pin)} onClick={() => void admin("pause")}>Pause</Button>
                <Button disabled={busy || bundle.household.chainStatus !== "paused" || (needsPin && !pin)} onClick={() => void admin("resume")}>Resume</Button>
                <Button
                  variant="danger"
                  disabled={busy || bundle.household.chainStatus === "revoked" || (needsPin && !pin)}
                  onClick={() => {
                    if (confirmRevoke) void admin("revoke");
                    else setConfirmRevoke(true);
                  }}
                >
                  {confirmRevoke ? "Tap again to revoke" : "Revoke"}
                </Button>
              </div>
              <div className="mt-4 space-y-2">
                {bundle.sellers.filter((seller) => seller.claimAddress).map((seller) => (
                  <div key={seller.id} className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{seller.displayName} · {seller.status}</span>
                    {seller.status === "approved" ? (
                      <Button variant="ghost" disabled={busy || (needsPin && !pin)} onClick={() => void admin("remove-seller", seller)}>Remove</Button>
                    ) : (
                      <Button variant="ghost" disabled={busy || (needsPin && !pin)} onClick={() => void admin("add-seller", seller)}>Approve</Button>
                    )}
                  </div>
                ))}
              </div>
              </div>
            </Card>
          )}
        </>
      ) : null}

      {actor.role === "spender" ? (
        <SpenderPaymentCard
          approvedSellers={approvedSellers}
          sellerId={sellerId}
          setSellerId={setSellerId}
          amount={amount}
          setAmount={setAmount}
          busy={busy}
          smartAccount={bundle.household.smartAccount}
          capStroops={bundle.household.capStroops}
          spenderName={actorName}
          needsPin={needsPin}
          pin={pin}
          setPin={setPin}
          onPay={(purpose, probe) => void pay(purpose, probe)}
        />
      ) : null}

      {actor.role === "seller" ? (
        <Card>
          <div id="seller-claim" className="scroll-mt-24">
          <h2 className="text-[17px] font-extrabold leading-[1.2]">Money waiting for you</h2>
          <p className="mt-1 text-sm font-semibold">
            Receiving address: {short(actorRow && "claimAddress" in actorRow ? actorRow.claimAddress : null)}
          </p>
          {ownSeller?.trustlineReady === true ? (
            <p role="status" className="mt-3 rounded-2xl border-2 border-pine bg-mint px-4 py-3 text-sm font-bold text-pine-dark">
              ✓ Ready to receive test dollars.
            </p>
          ) : ownSeller?.trustlineReady === false ? (
            <p role="alert" className="mt-3 rounded-2xl border-2 border-clay bg-clay-soft px-4 py-3 text-sm font-bold text-clay">
              Not ready to receive yet. Enter your PIN below and tap “Make ready to receive”. Payments stay blocked until this is done.
            </p>
          ) : (
            <p role="status" className="mt-3 rounded-2xl bg-amber-soft px-4 py-3 text-sm font-bold">
              We could not check readiness yet. Refresh below before paying.
            </p>
          )}
          <p className="mt-2 text-sm text-muted">
            Balance: {sellerBalance === null ? "checking…" : formatUsdc(sellerBalance)}. This is a
            test dollars waiting for you, not naira in a bank or OPay account. You bear your own chosen cash-out
            cost later; HouseRules adds no percentage or exit fee.
          </p>
          {ownSeller?.trustlineReady === true ? null : (
            <div className="mt-3">
              <PinField
                id="seller-pin"
                label="Seller PIN"
                hint={`Enter ${actorName}'s seller PIN last, just before you confirm. It clears after you confirm and when you switch role.`}
                pin={pin}
                setPin={setPin}
                disabled={busy}
              />
            </div>
          )}
          {ownSeller?.trustlineReady === true ? null : (
            <Button className="mt-3 w-full" disabled={busy || !pin} onClick={() => void sellerTrustline()}>
              Make ready to receive
            </Button>
          )}
          </div>
        </Card>
      ) : null}

      <Card>
        <h2 className="text-[17px] font-extrabold leading-[1.2]">People and sellers</h2>
        <ul className="mt-3 space-y-2 text-sm font-semibold">
          {bundle.members.map((member) => (
            <li key={member.id} className="flex justify-between gap-3">
              <span>{member.firstName} · {member.role}</span>
              <Badge tone={member.status === "active" ? "mint" : "amber"}>{member.status}</Badge>
            </li>
          ))}
          {bundle.sellers.map((seller) => (
            <li key={seller.id} className="flex justify-between gap-3">
              <span>
                {seller.displayName} · seller · {short(seller.claimAddress)}
                {seller.claimAddress
                  ? seller.trustlineReady === true
                    ? " · ready to receive"
                    : seller.trustlineReady === false
                      ? " · not ready to receive"
                      : " · readiness unknown"
                  : ""}
              </span>
              <Badge tone={seller.status === "approved" && seller.trustlineReady !== false ? "mint" : "amber"}>{seller.status}</Badge>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-muted">
          House money: {accountBalance === null ? "checking…" : formatUsdc(accountBalance)}
          {sellerBalance !== null ? ` · ${actor.role === "seller" ? "your" : "selected seller"} balance: ${formatUsdc(sellerBalance)}` : ""}
        </p>
        {bundle.household.deployTxHash ? (
          <a className="mt-2 block text-sm font-bold text-pine-dark underline" target="_blank" rel="noreferrer" href={`${NETWORK.explorerBase}/tx/${bundle.household.deployTxHash}`}>
            Setup receipt {short(bundle.household.deployTxHash)}
          </a>
        ) : null}
      </Card>

      <RoleSwitcher
        data={data}
        busy={busy}
        pin={pin}
        setPin={setPin}
        onSwitch={(target) => void switchRole(target)}
        onRecover={(target) => void recoverRole(target)}
      />

      <p className="text-sm text-muted">
        <Link className="font-bold text-pine-dark" href="/proof">Proof board</Link> ·{" "}
        <button className="font-bold text-pine-dark disabled:text-muted" type="button" disabled={busy} onClick={() => void refreshHousehold()}>Refresh household</button>
      </p>
    </div>
  );
}

export function TestnetInvite() {
  const [token] = useState(() =>
    typeof window === "undefined" ? "" : window.location.hash.replace(/^#/, ""),
  );
  const [preview, setPreview] = useState<{
    role: "spender" | "seller";
    invitedName?: string;
    payerName?: string;
    capStroops?: string;
  } | null>(null);
  const [method, setMethod] = useState<"passkey" | "pin">("passkey");
  const [pin, setPin] = useState("");
  const [busyLabel, setBusyLabel] = useState<string | null>(
    token ? "Checking invite…" : null,
  );
  const busy = busyLabel !== null;
  const [banner, setBanner] = useState<Banner | null>(() =>
    token
      ? null
      : {
          kind: "error",
          title: "Invite link incomplete",
          detail: "Open the full single-use link from the payer, or ask the payer to resend it.",
        },
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    void api<typeof preview>("/api/household/invite/preview", { token })
      .then((result) => {
        if (cancelled) return;
        setPreview(result);
        if (result?.role === "seller") setMethod("pin");
      })
      .catch((error) => {
        if (cancelled) return;
        setBanner({
          kind: "error",
          title: "Invite not usable",
          detail: plainChainError(error instanceof Error ? error.message : "Invite is invalid or expired."),
        });
      })
      .finally(() => {
        if (!cancelled) setBusyLabel(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function accept() {
    if (!preview) return;
    setBusyLabel("Setting up this phone…");
    setBanner({ kind: "info", title: "Setting up this phone…", detail: "Approve on this phone if prompted." });
    try {
      const signer = await ensureSigner(preview.role, preview.role === "seller" ? "pin" : method, pin);
      const claimAddress =
        preview.role === "seller"
          ? StrKey.encodeEd25519PublicKey(base64UrlToBytes(signer.publicKey) as never)
          : undefined;
      let claimEnvelopeXdr: string | undefined;
      if (preview.role === "seller" && claimAddress) {
        // Sponsored claim setup: server prepares, this phone signs with
        // the PIN key. Seller holds 0 XLM; trustline included.
        const prepared = await api<{ envelopeXdr: string | null }>(
          "/api/household/invite/claim-prepare",
          { token, claimAddress },
        );
        if (prepared.envelopeXdr) {
          const { TransactionBuilder } = await import("@stellar/stellar-sdk");
          const tx = TransactionBuilder.fromXDR(prepared.envelopeXdr, NETWORK.passphrase);
          const raw = window.localStorage.getItem(deviceKeyStorageKey("seller"));
          if (!raw) throw new Error("seller PIN key is not on this phone");
          const unlocked = await unlockDeviceKey({
            record: JSON.parse(raw) as DeviceKeyRecord,
            pin,
          });
          const signature = await unlocked.sign(new Uint8Array(tx.hash()));
          tx.addSignature(claimAddress, Buffer.from(signature).toString("base64"));
          claimEnvelopeXdr = tx.toXDR();
        }
      }
      await api("/api/household/invite/accept", { token, signer, claimAddress, claimEnvelopeXdr });
      window.location.href = "/household";
    } catch (error) {
      setBanner({
        kind: "error",
        title: "✕ Not done",
        detail: plainChainError(error instanceof Error ? error.message : "Invite acceptance failed."),
      });
    } finally {
      setPin("");
      setBusyLabel(null);
    }
  }

  return (
    <div className="space-y-[14px]">
      <BusyOverlay
        busy={busyLabel ? { label: busyLabel, detail: "Approve on this phone if prompted. Please wait — do not tap again." } : null}
      />
      <div>
        <Eyebrow>HouseRules invite · test preview</Eyebrow>
        <h1 className="mt-1 text-[27px] font-extrabold leading-[1.05]">
          {preview ? `Join as ${preview.role}` : banner?.kind === "error" ? banner.title : "Checking invite…"}
        </h1>
        {preview ? (
          <p className="mt-2 text-muted">
            {preview.invitedName ?? "You"} invited by {preview.payerName ?? "the payer"} · cap{" "}
            {formatUsdc(preview.capStroops)}.
          </p>
        ) : null}
      </div>
      <TestnetLabel />
      <BannerView banner={banner} />
      {preview ? (
        <Card>
          <div className="space-y-[14px]">
            {preview.role === "seller" ? (
              <p className="text-sm font-semibold">
                Sellers use a PIN so payments can wait safely for them.
                Open this link in Chrome, not inside WhatsApp.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Button disabled={busy} variant={method === "passkey" ? "primary" : "ghost"} onClick={() => { setMethod("passkey"); setPin(""); }}>Fingerprint</Button>
                <Button disabled={busy} variant={method === "pin" ? "primary" : "ghost"} onClick={() => { setMethod("pin"); setPin(""); }}>PIN</Button>
              </div>
            )}
            {(preview.role === "seller" || method === "pin") ? (
              <Field id="invite-pin" label={`${preview.role} PIN`} hint={`Choose the ${preview.role} PIN last: 4–6 digits, not a straight run.`}>
                <input id="invite-pin" className={inputClass} inputMode="numeric" type="password" disabled={busy} value={pin} onChange={(e) => setPin(e.target.value)} />
              </Field>
            ) : (
              <p className="text-sm text-muted">Fingerprint setup must happen in Chrome on {FROZEN_RP_ID}, not inside WhatsApp.</p>
            )}
            <Button className="w-full" disabled={busy} onClick={() => void accept()}>
              Accept invite
            </Button>
            <p className="text-sm text-muted">
              Correct page: <a className="font-bold text-pine-dark" href={`${FROZEN_ORIGIN}/household`}>{FROZEN_ORIGIN}/household</a>
            </p>
          </div>
        </Card>
      ) : banner?.kind === "error" ? (
        <Card>
          <p className="text-sm text-muted">Ask the payer to resend the full invite link, then open it in Chrome.</p>
          <Link href="/" className="mt-3 flex min-h-12 items-center justify-center rounded-xl bg-pine px-5 py-3 font-semibold text-white">Back to HouseRules home</Link>
        </Card>
      ) : null}
    </div>
  );
}
