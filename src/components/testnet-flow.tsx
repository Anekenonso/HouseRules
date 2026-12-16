"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { StrKey } from "@stellar/stellar-sdk";
import { Badge, Button, Card, Eyebrow, Field, inputClass } from "@/components/ui";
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
import type { SignerIdentity } from "@/lib/testnet/constants";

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
  }>;
  invites: Array<{ id: string; role: string; status: string }>;
};
type HouseholdData = {
  actor: { householdId: string; actorId: string; role: Role };
  bundle: Bundle;
  relayerPublicKey: string | null;
};
type Banner = { kind: "success" | "error" | "info"; title: string; detail: string; hash?: string };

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
  if (!match) throw new Error("enter an amount like 1 or 0.5 testnet USDC");
  const stroops = BigInt(match[1]) * 10_000_000n + BigInt((match[2] ?? "").padEnd(7, "0") || "0");
  if (stroops <= 0n) throw new Error("amount must be above zero");
  return stroops;
}

function formatUsdc(stroops: bigint | string | null | undefined): string {
  if (stroops === null || stroops === undefined) return "—";
  const value = BigInt(stroops);
  const whole = value / 10_000_000n;
  const fraction = (value % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return `${whole}${fraction ? `.${fraction}` : ""} testnet USDC`;
}

function short(value: string | null | undefined): string {
  if (!value) return "not yet";
  return value.length > 22 ? `${value.slice(0, 10)}…${value.slice(-8)}` : value;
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
  if (!credential) throw new Error("no passkey returned by this phone");
  const response = credential.response as AuthenticatorAttestationResponse;
  const checked = checkClientData(new Uint8Array(response.clientDataJSON), {
    type: "webauthn.create",
    challenge,
    origin: window.location.origin,
  });
  if (!checked.ok) throw new Error(`passkey check failed: ${checked.reason}`);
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
  if (!raw) throw new Error("PIN key is not on this phone; open your invite on the enrolled phone");
  const unlocked = await unlockDeviceKey({ record: JSON.parse(raw) as DeviceKeyRecord, pin });
  return pinAuthDigestSigner({ identity, sign: unlocked.sign });
}

function identityFromRow(row: {
  signerKind: SignerIdentity["kind"] | null;
  signerPublicKey: string | null;
  credentialId: string | null;
}): SignerIdentity {
  if (!row.signerKind || !row.signerPublicKey) throw new Error("signer is not enrolled yet");
  return {
    kind: row.signerKind,
    publicKey: row.signerPublicKey,
    ...(row.credentialId ? { credentialId: row.credentialId } : {}),
  };
}

function BannerView({ banner }: { banner: Banner | null }) {
  if (!banner) return null;
  return (
    <div
      role={banner.kind === "error" ? "alert" : "status"}
      className={`rounded-3xl border-2 p-5 ${
        banner.kind === "success"
          ? "border-pine bg-mint text-pine-dark"
          : banner.kind === "error"
            ? "border-clay bg-clay-soft text-clay"
            : "border-black/20 bg-white text-ink"
      }`}
    >
      <p className="text-xl font-extrabold">{banner.title}</p>
      <p className="mt-1 text-sm font-semibold">{banner.detail}</p>
      {banner.hash ? (
        <a
          className="mt-2 block break-all text-sm font-bold underline"
          href={`https://stellar.expert/explorer/testnet/tx/${banner.hash}`}
          target="_blank"
          rel="noreferrer"
        >
          View testnet proof hash {short(banner.hash)}
        </a>
      ) : null}
    </div>
  );
}

function TestnetLabel() {
  return (
    <p className="rounded-2xl bg-amber-soft px-4 py-3 text-sm font-semibold">
      Real Stellar testnet transactions with test USDC — no real money, no tester money, and no
      naira bank/OPay credit is claimed. A hash proves the testnet payment or refusal only.
    </p>
  );
}

export function TestnetFlow() {
  const [data, setData] = useState<HouseholdData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [firstName, setFirstName] = useState("Austin");
  const [cap, setCap] = useState("2");
  const [method, setMethod] = useState<"passkey" | "pin">("passkey");
  const [pin, setPin] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<"spender" | "seller">("spender");
  const [inviteLink, setInviteLink] = useState("");
  const [sellerId, setSellerId] = useState("");
  const [amount, setAmount] = useState("0.5");
  const [accountBalance, setAccountBalance] = useState<bigint | null>(null);
  const [sellerBalance, setSellerBalance] = useState<bigint | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api<HouseholdData>("/api/testnet/household");
      setData(next);
      const approved = next.bundle.sellers.find((seller) => seller.status === "approved");
      if (approved) setSellerId((current) => current || approved.id);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api<HouseholdData>("/api/testnet/household")
      .then((next) => {
        if (cancelled) return;
        setData(next);
        const approved = next.bundle.sellers.find((seller) => seller.status === "approved");
        if (approved) setSellerId((current) => current || approved.id);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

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

  async function run(title: string, action: () => Promise<Banner>) {
    setBusy(true);
    setBanner({ kind: "info", title, detail: "Approve on this phone if prompted, then wait here." });
    try {
      setBanner(await action());
      await load();
    } catch (error) {
      setBanner({
        kind: "error",
        title: "✕ Not done",
        detail: error instanceof Error ? error.message : "Something failed. Nothing was hidden.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function createHousehold() {
    await run("Creating household…", async () => {
      const signer = await ensureSigner("payer", method, pin);
      await api("/api/testnet/households", {
        firstName,
        capStroops: usdcToStroops(cap).toString(),
        signer,
      });
      return {
        kind: "success",
        title: "✓ Household created",
        detail: "Next: invite the spender, then invite a seller. Activation deploys the ruled account.",
      };
    });
  }

  async function createInvite() {
    await run("Creating invite…", async () => {
      const result = await api<{ invitePath: string }>("/api/testnet/invites", {
        role: inviteRole,
        firstName: inviteName,
      });
      const link = `${window.location.origin}${result.invitePath}`;
      setInviteLink(link);
      return {
        kind: "success",
        title: `✓ ${inviteRole} invite ready`,
        detail: "Send the single-use link below. It expires in 72 hours and stores only a hash server-side.",
      };
    });
  }

  async function activate() {
    await run("Deploying + funding ruled account…", async () => {
      const result = await api<{ smartAccount: string; deployTxHash: string | null; fundTxHash: string | null }>(
        "/api/testnet/activate",
        {},
      );
      return {
        kind: "success",
        title: "✓ Ruled account active",
        detail: `Smart account ${short(result.smartAccount)} funded with 10 testnet USDC.`,
        hash: result.fundTxHash ?? result.deployTxHash ?? undefined,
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
      const result = await api<{ txHash: string }>("/api/testnet/admin", {
        action,
        sellerId: seller?.id,
        signedEnvelopeXdr: envelope,
      });
      return {
        kind: "success",
        title: `✓ ${action} confirmed on testnet`,
        detail: "The payer owner signer authorised this rule change; relayer paid fee only.",
        hash: result.txHash,
      };
    });
  }

  async function pay(purpose: "payment" | "recorded_refusal", probe?: "unapproved" | "over-cap") {
    if (!data?.bundle.household.smartAccount || !data.relayerPublicKey || !actorRow) return;
    await run(purpose === "payment" ? "Signing payment…" : "Recording refusal…", async () => {
      const seller = data.bundle.sellers.find((candidate) => candidate.id === sellerId);
      const capStroops = BigInt(data.bundle.household.capStroops ?? "0");
      const amountStroops =
        probe === "over-cap" ? capStroops + 1_000_000n : usdcToStroops(amount);
      const destination =
        probe === "unapproved" ? data.relayerPublicKey : seller?.claimAddress;
      if (!destination) throw new Error("choose an approved seller first");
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
      }>("/api/testnet/payment", {
        sellerId: probe === "unapproved" ? undefined : seller?.id,
        destination: probe === "unapproved" ? destination : undefined,
        amountStroops: amountStroops.toString(),
        idempotencyKey: `hr_${crypto.randomUUID().replaceAll("-", "")}`,
        purpose,
        expectedRefusalCode: probe === "unapproved" ? 4108 : probe === "over-cap" ? 3221 : undefined,
        signedEnvelopeXdr: envelope,
      });
      return {
        kind: result.status === "submitted" || result.status === "failed_on_chain" ? "success" : "info",
        title:
          result.status === "submitted"
            ? "✓ Payment confirmed"
            : result.status === "failed_on_chain"
              ? `✓ Refusal recorded${result.refusal ? `: ${result.refusal.title} (${result.refusal.code})` : ""}`
              : `Payment ${result.status}`,
        detail:
          result.status === "submitted"
            ? "Testnet USDC moved to the seller claim address and a proof DB row was archived. No naira bank credit claimed."
            : "Submitted refusal hash archived as proof; balances unchanged apart from fee.",
        hash: result.txHash,
      };
    });
  }

  async function sellerTrustline() {
    if (!actorRow || !("claimAddress" in actorRow) || !actorRow.claimAddress) return;
    await run("Signing seller trustline…", async () => {
      const raw = window.localStorage.getItem(deviceKeyStorageKey("seller"));
      if (!raw) throw new Error("seller PIN key is not on this phone");
      const unlocked = await unlockDeviceKey({ record: JSON.parse(raw) as DeviceKeyRecord, pin });
      const envelope = await buildSellerTrustlineEnvelope({
        sellerAddress: actorRow.claimAddress as string,
        sign: unlocked.sign,
      });
      const result = await api<{ txHash: string }>("/api/testnet/seller/trustline", {
        signedEnvelopeXdr: envelope,
      });
      return {
        kind: "success",
        title: "✓ Seller claim can receive testnet USDC",
        detail: "Trustline confirmed. Claim balance is testnet USDC, not naira in a bank/OPay account.",
        hash: result.txHash,
      };
    });
  }

  if (loading) return <p className="font-semibold">Checking your testnet household…</p>;

  if (!data) {
    return (
      <div className="space-y-4">
        <div>
          <Eyebrow>Real testnet flow</Eyebrow>
          <h1 className="mt-1 text-3xl font-extrabold">Create the ruled household</h1>
          <p className="mt-2 text-black/70">
            Payer enrols first, invites spender + seller, then activation deploys the smart account
            with approved sellers and cap built in.
          </p>
        </div>
        <TestnetLabel />
        <BannerView banner={banner} />
        <Card>
          <div className="space-y-4">
            <Field id="payer-name" label="Payer first name">
              <input id="payer-name" className={inputClass} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            </Field>
            <Field id="cap" label="Daily cap (testnet USDC)" hint="Example: 2. Account is funded with 10 testnet USDC.">
              <input id="cap" className={inputClass} inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Button variant={method === "passkey" ? "primary" : "ghost"} onClick={() => setMethod("passkey")}>Passkey</Button>
              <Button variant={method === "pin" ? "primary" : "ghost"} onClick={() => setMethod("pin")}>PIN key</Button>
            </div>
            {method === "pin" ? (
              <Field id="pin" label="PIN for this phone key" hint="4–6 digits, not a straight run. Key stays encrypted on this phone.">
                <input id="pin" className={inputClass} inputMode="numeric" type="password" value={pin} onChange={(e) => setPin(e.target.value)} />
              </Field>
            ) : (
              <p className="text-sm text-black/60">Use Chrome on {FROZEN_RP_ID}; WhatsApp webview cannot enrol passkeys.</p>
            )}
            <Button className="w-full" disabled={busy} onClick={() => void createHousehold()}>
              Enrol payer + create household
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const { bundle, actor } = data;
  const spender = bundle.members.find((member) => member.role === "spender");
  const approvedSellers = bundle.sellers.filter((seller) => seller.status === "approved");
  const needsPin = actorRow?.signerKind === "pin-ed25519" || actor.role === "seller";

  return (
    <div className="space-y-4">
      <div>
        <Eyebrow>Real testnet flow · {actor.role}</Eyebrow>
        <h1 className="mt-1 text-3xl font-extrabold">HouseRules household</h1>
        <p className="mt-2 text-black/70">
          Status <strong>{bundle.household.chainStatus}</strong> · cap {formatUsdc(bundle.household.capStroops)} ·
          account {short(bundle.household.smartAccount)}
        </p>
      </div>
      <TestnetLabel />
      <BannerView banner={banner} />

      <Card>
        <h2 className="text-lg font-extrabold">People + sellers</h2>
        <ul className="mt-3 space-y-2 text-sm font-semibold">
          {bundle.members.map((member) => (
            <li key={member.id} className="flex justify-between gap-3">
              <span>{member.firstName} · {member.role}</span>
              <Badge tone={member.status === "active" ? "mint" : "amber"}>{member.status}</Badge>
            </li>
          ))}
          {bundle.sellers.map((seller) => (
            <li key={seller.id} className="flex justify-between gap-3">
              <span>{seller.displayName} · seller · {short(seller.claimAddress)}</span>
              <Badge tone={seller.status === "approved" ? "mint" : "amber"}>{seller.status}</Badge>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-black/60">
          Ruled balance: {accountBalance === null ? "checking…" : formatUsdc(accountBalance)}
          {sellerBalance !== null ? ` · selected/own seller claim: ${formatUsdc(sellerBalance)}` : ""}
        </p>
        {bundle.household.deployTxHash ? (
          <a className="mt-2 block text-sm font-bold text-pine underline" target="_blank" rel="noreferrer" href={`https://stellar.expert/explorer/testnet/tx/${bundle.household.deployTxHash}`}>
            Deploy hash {short(bundle.household.deployTxHash)}
          </a>
        ) : null}
      </Card>

      {needsPin ? (
        <Card>
          <Field id="unlock-pin" label="PIN to sign on this phone">
            <input id="unlock-pin" className={inputClass} inputMode="numeric" type="password" value={pin} onChange={(e) => setPin(e.target.value)} />
          </Field>
        </Card>
      ) : null}

      {actor.role === "payer" ? (
        <>
          <Card>
            <h2 className="text-lg font-extrabold">Invite spender / seller</h2>
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <Button variant={inviteRole === "spender" ? "primary" : "ghost"} onClick={() => setInviteRole("spender")}>Spender</Button>
                <Button variant={inviteRole === "seller" ? "primary" : "ghost"} onClick={() => setInviteRole("seller")}>Seller</Button>
              </div>
              <Field id="invite-name" label="First name">
                <input id="invite-name" className={inputClass} value={inviteName} onChange={(e) => setInviteName(e.target.value)} />
              </Field>
              <Button className="w-full" disabled={busy || !inviteName.trim()} onClick={() => void createInvite()}>
                Create single-use invite
              </Button>
              {inviteLink ? (
                <div className="space-y-2">
                  <p className="break-all rounded-2xl bg-black/5 p-3 text-sm font-semibold">{inviteLink}</p>
                  <Button variant="ghost" className="w-full" onClick={() => void navigator.clipboard.writeText(inviteLink)}>
                    Copy invite link
                  </Button>
                </div>
              ) : null}
            </div>
          </Card>

          {!bundle.household.smartAccount ? (
            <Card>
              <h2 className="text-lg font-extrabold">Activate ruled account</h2>
              <p className="mt-1 text-sm text-black/60">
                Needs active spender + at least one enrolled seller. Deploys with cap + approved
                sellers, then funds 10 testnet USDC.
              </p>
              <Button className="mt-3 w-full" disabled={busy || !spender || approvedSellers.length === 0} onClick={() => void activate()}>
                Deploy + fund testnet account
              </Button>
            </Card>
          ) : (
            <Card>
              <h2 className="text-lg font-extrabold">Payer controls</h2>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <Button disabled={busy} onClick={() => void admin("pause")}>Pause</Button>
                <Button disabled={busy} onClick={() => void admin("resume")}>Resume</Button>
                <Button variant="danger" disabled={busy} onClick={() => void admin("revoke")}>Revoke</Button>
              </div>
              <div className="mt-4 space-y-2">
                {bundle.sellers.filter((seller) => seller.claimAddress).map((seller) => (
                  <div key={seller.id} className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{seller.displayName} · {seller.status}</span>
                    {seller.status === "approved" ? (
                      <Button variant="ghost" disabled={busy} onClick={() => void admin("remove-seller", seller)}>Remove</Button>
                    ) : (
                      <Button variant="ghost" disabled={busy} onClick={() => void admin("add-seller", seller)}>Approve</Button>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      ) : null}

      {actor.role === "spender" ? (
        <Card>
          <h2 className="text-lg font-extrabold">Pay approved seller</h2>
          <div className="mt-3 space-y-3">
            <Field id="seller" label="Approved seller">
              <select id="seller" className={inputClass} value={sellerId} onChange={(e) => setSellerId(e.target.value)}>
                <option value="">Choose seller</option>
                {approvedSellers.map((seller) => (
                  <option key={seller.id} value={seller.id}>{seller.displayName}</option>
                ))}
              </select>
            </Field>
            <Field id="amount" label="Amount (testnet USDC)">
              <input id="amount" className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Button className="w-full" disabled={busy || !sellerId || !bundle.household.smartAccount} onClick={() => void pay("payment")}>
              Sign + pay seller
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy || !bundle.household.smartAccount} onClick={() => void pay("recorded_refusal", "unapproved")}>
                Record unapproved refusal
              </Button>
              <Button variant="ghost" disabled={busy || !sellerId || !bundle.household.smartAccount} onClick={() => void pay("recorded_refusal", "over-cap")}>
                Record over-cap refusal
              </Button>
            </div>
            <p className="text-sm text-black/60">
              Refusal probes are deliberately submitted failed testnet transactions, so the hash is
              real proof. Simulated refusals elsewhere remain hashless.
            </p>
          </div>
        </Card>
      ) : null}

      {actor.role === "seller" ? (
        <Card>
          <h2 className="text-lg font-extrabold">Seller claim</h2>
          <p className="mt-1 break-all text-sm font-semibold">
            Claim address: {actorRow && "claimAddress" in actorRow ? actorRow.claimAddress : "not enrolled"}
          </p>
          <p className="mt-2 text-sm text-black/60">
            Balance: {sellerBalance === null ? "checking…" : formatUsdc(sellerBalance)}. This is a
            testnet USDC claim balance, not naira in bank/OPay. Seller bears her own chosen exit
            cost later; HouseRules adds no percentage or exit fee.
          </p>
          <Button className="mt-3 w-full" disabled={busy} onClick={() => void sellerTrustline()}>
            Sign USDC trustline with PIN
          </Button>
        </Card>
      ) : null}

      <p className="text-sm text-black/60">
        <Link className="font-bold text-pine" href="/proof">Proof board</Link> ·{" "}
        <button className="font-bold text-pine" type="button" onClick={() => void load()}>Refresh household</button>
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
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(() =>
    token
      ? null
      : {
          kind: "error",
          title: "Invite link incomplete",
          detail: "Open the full single-use link from the payer.",
        },
  );

  useEffect(() => {
    if (!token) return;
    void api<typeof preview>("/api/testnet/invite/preview", { token })
      .then((result) => {
        setPreview(result);
        if (result?.role === "seller") setMethod("pin");
      })
      .catch((error) =>
        setBanner({
          kind: "error",
          title: "Invite not usable",
          detail: error instanceof Error ? error.message : "Invite is invalid or expired.",
        }),
      );
  }, [token]);

  async function accept() {
    if (!preview) return;
    setBusy(true);
    setBanner({ kind: "info", title: "Enrolling this phone…", detail: "Approve on this phone if prompted." });
    try {
      const signer = await ensureSigner(preview.role, preview.role === "seller" ? "pin" : method, pin);
      const claimAddress =
        preview.role === "seller"
          ? StrKey.encodeEd25519PublicKey(base64UrlToBytes(signer.publicKey) as never)
          : undefined;
      await api("/api/testnet/invite/accept", { token, signer, claimAddress });
      window.location.href = "/testnet";
    } catch (error) {
      setBanner({
        kind: "error",
        title: "✕ Not done",
        detail: error instanceof Error ? error.message : "Invite acceptance failed.",
      });
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <Eyebrow>HouseRules invite · testnet</Eyebrow>
        <h1 className="mt-1 text-3xl font-extrabold">
          {preview ? `Join as ${preview.role}` : "Checking invite…"}
        </h1>
        {preview ? (
          <p className="mt-2 text-black/70">
            {preview.invitedName ?? "You"} invited by {preview.payerName ?? "the payer"} · cap{" "}
            {formatUsdc(preview.capStroops)}.
          </p>
        ) : null}
      </div>
      <TestnetLabel />
      <BannerView banner={banner} />
      {preview ? (
        <Card>
          <div className="space-y-4">
            {preview.role === "seller" ? (
              <p className="text-sm font-semibold">
                Seller claim uses a PIN device key so the claim address can hold testnet USDC.
                Open this link in Chrome, not inside WhatsApp.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Button variant={method === "passkey" ? "primary" : "ghost"} onClick={() => setMethod("passkey")}>Passkey</Button>
                <Button variant={method === "pin" ? "primary" : "ghost"} onClick={() => setMethod("pin")}>PIN key</Button>
              </div>
            )}
            {(preview.role === "seller" || method === "pin") ? (
              <Field id="invite-pin" label="PIN for this phone key" hint="4–6 digits, not a straight run.">
                <input id="invite-pin" className={inputClass} inputMode="numeric" type="password" value={pin} onChange={(e) => setPin(e.target.value)} />
              </Field>
            ) : (
              <p className="text-sm text-black/60">Passkey enrolment must happen in Chrome on {FROZEN_RP_ID}, not a WhatsApp webview.</p>
            )}
            <Button className="w-full" disabled={busy} onClick={() => void accept()}>
              Enrol + accept invite
            </Button>
            <p className="text-sm text-black/60">
              Frozen origin: <a className="font-bold text-pine" href={`${FROZEN_ORIGIN}/testnet`}>{FROZEN_ORIGIN}/testnet</a>
            </p>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
