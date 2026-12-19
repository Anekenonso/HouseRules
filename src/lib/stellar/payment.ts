/**
 * Payment intent validation + signed-envelope inspection guard.
 *
 * Trust model: the relayer pays FEES ONLY; the sponsor only creates
 * seller claim accounts (2 XLM each) and never funds households.
 * It can never move principal or alter signed authorization, because:
 * - Soroban path: the transaction source is the relayer (fee payer),
 *   the single operation is a token `transfer` invoke, and the smart
 *   account's auth entry arrives PRE-SIGNED by the spender. The
 *   relayer's envelope signature authorizes only its own fee/sequence.
 * - Fee-bump path: the inner transaction is pre-signed by its source
 *   (e.g. a seller moving their own claim balance); the relayer signs
 *   only the fee-bump wrapper. The inner transaction is unalterable.
 *
 * The guard REJECTS anything where the relayer would need to sign a
 * principal-moving operation or an auth entry, anything whose decoded
 * transfer does not exactly match the declared intent (from / to /
 * token / amount), and anything outside demo fee/amount/time bounds.
 * Recorded refusals use the same shape: a deliberately submitted
 * transfer the account rules refuse, leaving a failed-tx hash.
 */
import {
  Address,
  Keypair,
  StrKey,
  TransactionBuilder,
  scValToNative,
  xdr,
  type FeeBumpTransaction,
  type Transaction,
} from "@stellar/stellar-sdk";
import { z } from "zod";
import { isContractAddress } from "./explorer";
import { CAPS, passphraseFor } from "./network";
import { isKnownRefusalCode } from "./refusal";

/** Demo guard rails. Amounts are token stroops (USDC SAC, 7 decimals). */
export const MAX_PAYMENT_STROOPS = CAPS.maxPaymentStroops; // 20 USDC
/**
 * Per-envelope fee ceiling: 0.5 XLM. Simulation-assembled
 * HouseRules envelopes carry a max fee well above the fee finally
 * charged (unused Soroban resource fee is refunded): Austin's live
 * payment simulated at 3,251,495 stroops and 2026-12-16 spike max
 * fees reached 3,692,142 stroops, while charged fees stayed below
 * 2,000,000. 5,000,000 gives roughly 35% headroom over the highest
 * observed assembled fee and remains a hard bound on both networks.
 */
export const MAX_FEE_STROOPS = CAPS.maxFeeStroops;

export function feeWithinCap(feeStroops: bigint | string): boolean {
  return BigInt(feeStroops) <= MAX_FEE_STROOPS;
}
export const MAX_TIME_BOUND_SECONDS = 900;

const stroopsString = z
  .string()
  .regex(/^[1-9]\d*$/, "amountStroops must be a positive integer string")
  .refine((v) => /^[1-9]\d*$/.test(v) && BigInt(v) <= MAX_PAYMENT_STROOPS, {
    message: `amountStroops exceeds the 20 USDC payment cap (${MAX_PAYMENT_STROOPS} stroops)`,
  });

export const paymentIntentSchema = z.strictObject({
  idempotencyKey: z
    .string()
    .regex(/^[A-Za-z0-9_-]{16,128}$/, "idempotencyKey must be 16-128 chars [A-Za-z0-9_-]"),
  network: z.enum(["testnet", "mainnet"]),
  purpose: z.enum(["payment", "recorded_refusal"]).default("payment"),
  /** Smart account the principal moves from (C address). */
  smartAccount: z.string().refine(isContractAddress, "smartAccount must be a C address"),
  /** Seller destination. G or C; muxed (M) is not a Soroban transfer target. */
  seller: z
    .string()
    .refine(
      (v) => StrKey.isValidEd25519PublicKey(v) || isContractAddress(v),
      "seller must be a G or C address",
    ),
  token: z.string().refine(isContractAddress, "token must be a C address"),
  amountStroops: stroopsString,
  /** Expected refusal code, only meaningful for recorded_refusal probes. */
  expectedRefusalCode: z
    .number()
    .int()
    .refine(isKnownRefusalCode, "expectedRefusalCode must be a known refusal code")
    .optional(),
  /** Pre-signed (principal auth) envelope, base64 XDR, for `network`. */
  signedEnvelopeXdr: z
    .string()
    .min(40)
    .max(200_000)
    .regex(/^[A-Za-z0-9+/=]+$/, "signedEnvelopeXdr must be base64 XDR"),
});

export type PaymentIntent = z.infer<typeof paymentIntentSchema>;

export type IntentValidation =
  | { ok: true; intent: PaymentIntent }
  | { ok: false; issues: string[] };

export function validatePaymentIntent(input: unknown): IntentValidation {
  const parsed = paymentIntentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map(
        (i) => `${i.path.join(".") || "body"}: ${i.message}`,
      ),
    };
  }
  if (parsed.data.purpose === "payment" && parsed.data.expectedRefusalCode !== undefined) {
    return { ok: false, issues: ["expectedRefusalCode: only for recorded_refusal"] };
  }
  return { ok: true, intent: parsed.data };
}

// ---------- Envelope inspection ----------

export type GuardRejectCode =
  | "unparseable_envelope"
  | "fee_payer_mismatch"
  | "relayer_principal_op"
  | "relayer_auth_required"
  | "unsigned_principal_auth"
  | "unexpected_operation"
  | "intent_mismatch"
  | "fee_too_high"
  | "time_bounds_invalid"
  | "unknown_signer"
  | "inner_unsigned";

export interface EnvelopeSummary {
  kind: "soroban_invoke" | "fee_bump";
  /** Computed tx hash for the intent network (signatures do not change it). */
  txHash: string;
  feePayer: string;
  feeStroops: string;
  source: string;
  operationType: string;
  /** Addresses that signed auth entries (never the relayer). */
  authAddresses: string[];
  transfer: { from: string; to: string; token: string; amountStroops: string } | null;
  /** True when the relayer still has to add its fee/source signature. */
  relayerSignaturePending: boolean;
}

export type EnvelopeInspection =
  | {
      ok: true;
      summary: EnvelopeSummary;
      tx: Transaction | FeeBumpTransaction;
    }
  | { ok: false; code: GuardRejectCode; message: string };

export interface InspectOptions {
  relayerPublicKey: string;
  maxFeeStroops?: bigint;
  nowSeconds?: number;
}

function reject(code: GuardRejectCode, message: string): EnvelopeInspection {
  return { ok: false, code, message };
}

/** js-xdr fields are properties in this SDK; tolerate method-style too. */
function field<T>(obj: unknown, name: string): T {
  const v = (obj as Record<string, unknown>)[name];
  return (typeof v === "function" ? (v as () => T).call(obj) : v) as T;
}

/** js-xdr opaque fields wrap bytes in { value: Uint8Array }. */
function bytesOf(v: unknown): Buffer {
  const inner = (v as { value?: unknown })?.value ?? v;
  return Buffer.from(inner as Uint8Array);
}

function signatureHints(tx: Transaction | FeeBumpTransaction): Buffer[] {
  return tx.signatures.map((s) => bytesOf(field(s, "hint")));
}

function hintOf(publicKey: string): Buffer {
  return Buffer.from(Keypair.fromPublicKey(publicKey).signatureHint());
}

function checkTimeBounds(
  tx: Transaction,
  nowSeconds: number,
): string | null {
  const bounds = tx.timeBounds;
  if (!bounds) return "transaction must carry time bounds";
  const min = Number(bounds.minTime);
  const max = Number(bounds.maxTime);
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= 0) {
    return "transaction must carry a finite maxTime";
  }
  if (max <= nowSeconds) return "transaction time bounds already expired";
  if (max > nowSeconds + MAX_TIME_BOUND_SECONDS) {
    return `maxTime more than ${MAX_TIME_BOUND_SECONDS}s out; auth must stay short-lived`;
  }
  if (min > nowSeconds + 60) return "minTime is in the future";
  return null;
}

interface AuthEntryInfo {
  address: string | null; // null = source-account credentials
  signed: boolean;
  rootContract: string | null;
  rootFunction: string | null;
}

function authEntryInfo(entry: xdr.SorobanAuthorizationEntry): AuthEntryInfo {
  const creds = entry.credentials as unknown as {
    type: string;
    address?: xdr.SorobanAddressCredentials;
    addressV2?: xdr.SorobanAddressCredentials;
  };
  const addrCreds = creds.address ?? creds.addressV2;
  let rootContract: string | null = null;
  let rootFunction: string | null = null;
  const fn = field<{ type: string }>(entry.rootInvocation, "function");
  if (fn.type === "sorobanAuthorizedFunctionTypeContractFn") {
    const args = field<unknown>(fn, "contractFn");
    rootContract = Address.fromScAddress(
      field<xdr.ScAddress>(args, "contractAddress"),
    ).toString();
    rootFunction = String(field<unknown>(args, "functionName"));
  }
  if (!addrCreds) {
    return { address: null, signed: true, rootContract, rootFunction };
  }
  return {
    address: Address.fromScAddress(field<xdr.ScAddress>(addrCreds, "address")).toString(),
    signed: field<{ type: string }>(addrCreds, "signature").type !== "scvVoid",
    rootContract,
    rootFunction,
  };
}

/** Decode a token transfer invoke; null when the op is not that shape. */
function decodeTransfer(
  op: Transaction["operations"][number],
): EnvelopeSummary["transfer"] {
  if (op.type !== "invokeHostFunction") return null;
  const func = (op as { func: xdr.HostFunction }).func;
  if (func.type !== "hostFunctionTypeInvokeContract") return null;
  const invoke = field<unknown>(func, "invokeContract");
  if (String(field<unknown>(invoke, "functionName")) !== "transfer") return null;
  const args = field<xdr.ScVal[]>(invoke, "args");
  if (args.length !== 3) return null;
  try {
    const from = scValToNative(args[0]) as string;
    const to = scValToNative(args[1]) as string;
    const amount = scValToNative(args[2]) as bigint;
    if (typeof from !== "string" || typeof to !== "string") return null;
    return {
      from,
      to,
      token: Address.fromScAddress(field<xdr.ScAddress>(invoke, "contractAddress")).toString(),
      amountStroops: amount.toString(),
    };
  } catch {
    return null;
  }
}

function inspectSoroban(
  tx: Transaction,
  intent: PaymentIntent,
  opts: InspectOptions,
): EnvelopeInspection {
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (tx.source !== opts.relayerPublicKey) {
    return reject(
      "fee_payer_mismatch",
      "transaction source (fee payer) is not the relayer; relayer will not sign another account's envelope",
    );
  }
  if (BigInt(tx.fee) > (opts.maxFeeStroops ?? MAX_FEE_STROOPS)) {
    return reject("fee_too_high", `fee ${tx.fee} stroops exceeds demo fee cap`);
  }
  const timeError = checkTimeBounds(tx, now);
  if (timeError) return reject("time_bounds_invalid", timeError);
  if (tx.operations.length !== 1) {
    return reject("unexpected_operation", "exactly one operation per envelope");
  }
  const op = tx.operations[0];
  if (op.type !== "invokeHostFunction") {
    // A classic op sourced from the relayer would spend relayer
    // principal (payment, createAccount, ...). Never sign that.
    return reject(
      "relayer_principal_op",
      `operation ${op.type} would move relayer principal; only pre-authorized Soroban invokes are relayed`,
    );
  }
  if (op.source && op.source !== tx.source) {
    return reject("unexpected_operation", "operation source must be the fee payer or unset");
  }
  const transfer = decodeTransfer(op);
  if (!transfer) {
    return reject("unexpected_operation", "operation is not a token transfer invoke");
  }
  if (
    transfer.from !== intent.smartAccount ||
    transfer.to !== intent.seller ||
    transfer.token !== intent.token ||
    transfer.amountStroops !== intent.amountStroops
  ) {
    return reject(
      "intent_mismatch",
      "decoded transfer (from/to/token/amount) does not match the declared intent",
    );
  }
  const auth = ((op as { auth?: xdr.SorobanAuthorizationEntry[] }).auth ?? []).map(
    authEntryInfo,
  );
  if (auth.length === 0) {
    return reject("unsigned_principal_auth", "no auth entries: principal authorization must arrive pre-signed");
  }
  for (const entry of auth) {
    if (entry.address === null) {
      // Source-account credentials mean the relayer (source) would be
      // authorizing the contract call itself. Refuse.
      return reject(
        "relayer_auth_required",
        "source-account auth credentials would make the relayer authorize the call",
      );
    }
    if (entry.address === opts.relayerPublicKey) {
      return reject(
        "relayer_auth_required",
        "an auth entry is addressed to the relayer; relayer never signs principal auth",
      );
    }
    if (!entry.signed) {
      return reject("unsigned_principal_auth", `auth entry for ${entry.address} is unsigned`);
    }
  }
  const accountEntries = auth.filter((e) => e.address === intent.smartAccount);
  if (accountEntries.length > 1) {
    return reject("unexpected_operation", "multiple auth entries for the smart account");
  }
  const accountEntry = accountEntries[0];
  if (!accountEntry) {
    return reject("unsigned_principal_auth", "no pre-signed auth entry for the smart account");
  }
  if (accountEntry.rootContract !== intent.token || accountEntry.rootFunction !== "transfer") {
    return reject("intent_mismatch", "smart-account auth entry does not authorize this token transfer");
  }
  // Envelope signatures: the relayer's own fee signature may be pending
  // or present; anyone else's signature means this is not the envelope
  // shape we relay.
  const relayerHint = hintOf(opts.relayerPublicKey);
  const hints = signatureHints(tx);
  if (hints.some((h) => !h.equals(relayerHint))) {
    return reject("unknown_signer", "envelope carries a non-relayer signature");
  }
  return {
    ok: true,
    tx,
    summary: {
      kind: "soroban_invoke",
      txHash: Buffer.from(tx.hash()).toString("hex"),
      feePayer: tx.source,
      feeStroops: tx.fee,
      source: tx.source,
      operationType: op.type,
      authAddresses: auth.map((e) => e.address as string),
      transfer,
      relayerSignaturePending: hints.length === 0,
    },
  };
}

/** Classic decimal amount string -> stroops, or null. */
function classicAmountToStroops(amount: string): string | null {
  const match = amount.match(/^(\d+)(?:\.(\d{1,7}))?$/);
  if (!match) return null;
  const frac = (match[2] ?? "").padEnd(7, "0");
  return (BigInt(match[1]) * 10_000_000n + BigInt(frac || "0")).toString();
}

function inspectFeeBump(
  tx: FeeBumpTransaction,
  intent: PaymentIntent,
  opts: InspectOptions,
): EnvelopeInspection {
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (tx.feeSource !== opts.relayerPublicKey) {
    return reject("fee_payer_mismatch", "fee-bump fee source is not the relayer");
  }
  if (BigInt(tx.fee) > (opts.maxFeeStroops ?? MAX_FEE_STROOPS)) {
    return reject("fee_too_high", `fee ${tx.fee} stroops exceeds demo fee cap`);
  }
  const inner = tx.innerTransaction;
  if (inner.source === opts.relayerPublicKey) {
    return reject(
      "relayer_principal_op",
      "inner transaction source is the relayer; relayer never originates principal movement",
    );
  }
  const timeError = checkTimeBounds(inner, now);
  if (timeError) return reject("time_bounds_invalid", timeError);
  if (inner.operations.length !== 1) {
    return reject("unexpected_operation", "exactly one inner operation per envelope");
  }
  const op = inner.operations[0];
  if (op.source === opts.relayerPublicKey) {
    return reject("relayer_principal_op", "inner operation is sourced from the relayer");
  }
  // Inner must arrive pre-signed by its source, verifiably: the relayer
  // adds only the wrapper signature and cannot alter the inner tx.
  const innerHash = inner.hash();
  const sourceKey = Keypair.fromPublicKey(inner.source);
  const innerSigned = inner.signatures.some((s) =>
    sourceKey.verify(innerHash, bytesOf(field(s, "signature"))),
  );
  if (!innerSigned) {
    return reject("inner_unsigned", "inner transaction is not signed by its source");
  }
  let transfer: EnvelopeSummary["transfer"] = null;
  if (op.type === "payment") {
    const amountStroops = classicAmountToStroops(op.amount);
    if (op.destination !== intent.seller || amountStroops !== intent.amountStroops) {
      return reject("intent_mismatch", "inner payment destination/amount does not match the declared intent");
    }
    transfer = {
      from: inner.source,
      to: op.destination,
      token: intent.token,
      amountStroops: amountStroops as string,
    };
  } else if (op.type === "invokeHostFunction") {
    transfer = decodeTransfer(op);
    if (
      !transfer ||
      transfer.from !== intent.smartAccount ||
      transfer.to !== intent.seller ||
      transfer.token !== intent.token ||
      transfer.amountStroops !== intent.amountStroops
    ) {
      return reject("intent_mismatch", "inner invoke does not match the declared intent");
    }
    const auth = ((op as { auth?: xdr.SorobanAuthorizationEntry[] }).auth ?? []).map(
      authEntryInfo,
    );
    if (auth.some((e) => e.address === null || e.address === opts.relayerPublicKey)) {
      return reject("relayer_auth_required", "inner auth would require the relayer to authorize principal movement");
    }
    if (auth.some((e) => !e.signed)) {
      return reject("unsigned_principal_auth", "inner auth entry is unsigned");
    }
  } else {
    return reject("unexpected_operation", `inner operation ${op.type} is not relayed`);
  }
  const relayerHint = hintOf(opts.relayerPublicKey);
  const hints = signatureHints(tx);
  if (hints.some((h) => !h.equals(relayerHint))) {
    return reject("unknown_signer", "fee-bump wrapper carries a non-relayer signature");
  }
  return {
    ok: true,
    tx,
    summary: {
      kind: "fee_bump",
      txHash: Buffer.from(tx.hash()).toString("hex"),
      feePayer: tx.feeSource,
      feeStroops: tx.fee,
      source: inner.source,
      operationType: op.type,
      authAddresses: [],
      transfer,
      relayerSignaturePending: hints.length === 0,
    },
  };
}

/**
 * Inspect a pre-signed envelope against the declared intent. Pure and
 * offline: parsing uses the intent network's passphrase, so hashes and
 * signature checks are scoped to that network. This never signs.
 */
export function inspectEnvelope(
  intent: PaymentIntent,
  opts: InspectOptions,
): EnvelopeInspection {
  if (!StrKey.isValidEd25519PublicKey(opts.relayerPublicKey)) {
    return reject("fee_payer_mismatch", "relayer public key is not configured");
  }
  let tx: Transaction | FeeBumpTransaction;
  try {
    tx = TransactionBuilder.fromXDR(intent.signedEnvelopeXdr, passphraseFor(intent.network));
  } catch {
    return reject("unparseable_envelope", "signedEnvelopeXdr is not a parseable transaction envelope");
  }
  const isFeeBump = "innerTransaction" in tx;
  return isFeeBump
    ? inspectFeeBump(tx as FeeBumpTransaction, intent, opts)
    : inspectSoroban(tx as Transaction, intent, opts);
}
