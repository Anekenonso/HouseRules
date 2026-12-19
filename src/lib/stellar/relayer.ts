/**
 * Relayer submission: idempotency, rate-limit/demo-budget guards, and
 * fee-only signing + submission of pre-authorized envelopes.
 *
 * Invariants:
 * - One configured network (testnet or mainnet). An intent or endpoint
 *   for the other network is refused, never relayed.
 * - The relayer signs ONLY its fee/source (Soroban) or fee-bump
 *   wrapper signature, after inspectEnvelope() passes. It cannot move
 *   principal or alter signed auth (see payment.ts).
 * - Idempotency: same key + same envelope returns the prior result;
 *   same key + different envelope is a conflict; same envelope under
 *   a new key is a duplicate. A submission whose outcome is UNKNOWN
 *   (network error after send) is never resubmitted under that key or
 *   envelope — that is how double-pay is prevented.
 * - Submitted-failure refusals are successes of submission: they
 *   return their hash + decoded refusal code as public proof.
 *
 * The in-memory registry/limiter/budget are single-instance demo
 * guards. The interfaces are async so a DB-backed registry (unique
 * constraint on key + envelope hash) can replace them without API
 * changes; do not run multiple instances on the in-memory versions.
 */
import { createHash } from "node:crypto";
import {
  Keypair,
  StrKey,
  rpc,
  xdr,
  type FeeBumpTransaction,
  type Transaction,
} from "@stellar/stellar-sdk";
import { explorerTxUrlOrNull } from "./explorer";
import {
  CAPS,
  resolveNetwork,
  type StellarNetworkName,
} from "./network";
import {
  inspectEnvelope,
  validatePaymentIntent,
  type EnvelopeSummary,
  type PaymentIntent,
} from "./payment";
import {
  decodeRefusal,
  extractRefusalCode,
  isKnownRefusalCode,
  type DecodedRefusal,
} from "./refusal";

// ---------- Config ----------

export interface RelayerConfig {
  configured: boolean;
  /** Labelled reason when not configured; never contains secret values. */
  reason: "ok" | "relayer_not_configured" | "relayer_misconfigured" | "network_mismatch";
  network: StellarNetworkName;
  relayerPublicKey: string | null;
  rpcUrl: string;
  horizonUrl: string;
  dailyMaxSubmissions: number;
  dailyFeeBudgetStroops: bigint;
  rateLimitPerMinute: number;
  /** Internal only; never serialize this object to a client. */
  keypair: Keypair | null;
}

/**
 * Daily relayer ceilings: 20 XLM of reserved fees and 100 submissions.
 * Env may only lower them; values above the ceiling are clamped.
 */
export const DEFAULT_DAILY_FEE_BUDGET_STROOPS =
  CAPS.relayerDailyFeeBudgetStroops;
export const DEFAULT_DAILY_MAX_SUBMISSIONS =
  CAPS.relayerDailyMaxSubmissions;

function positiveInt(raw: string | undefined, fallback: number, max: number): number {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? Math.min(n, max) : fallback;
}

/** Read relayer config from env. Placeholder/invalid secrets = not configured. */
export function relayerConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): RelayerConfig {
  let networkConfig;
  try {
    networkConfig = resolveNetwork(env);
  } catch {
    return {
      configured: false,
      reason: "network_mismatch",
      network: "testnet",
      relayerPublicKey: null,
      rpcUrl: env.STELLAR_RPC_URL || env.NEXT_PUBLIC_STELLAR_RPC_URL || "",
      horizonUrl: env.STELLAR_HORIZON_URL || "",
      dailyMaxSubmissions: DEFAULT_DAILY_MAX_SUBMISSIONS,
      dailyFeeBudgetStroops: DEFAULT_DAILY_FEE_BUDGET_STROOPS,
      rateLimitPerMinute: positiveInt(env.RELAYER_RATE_LIMIT_PER_MINUTE, 10, 600),
      keypair: null,
    };
  }
  const base: RelayerConfig = {
    configured: false,
    reason: "relayer_not_configured",
    network: networkConfig.name,
    relayerPublicKey: null,
    rpcUrl: networkConfig.rpcUrl,
    horizonUrl: networkConfig.horizonUrl,
    dailyMaxSubmissions: positiveInt(
      env.RELAYER_DAILY_MAX_SUBMISSIONS,
      DEFAULT_DAILY_MAX_SUBMISSIONS,
      DEFAULT_DAILY_MAX_SUBMISSIONS,
    ),
    dailyFeeBudgetStroops: BigInt(
      positiveInt(
        env.RELAYER_DAILY_FEE_BUDGET_STROOPS,
        Number(DEFAULT_DAILY_FEE_BUDGET_STROOPS),
        Number(DEFAULT_DAILY_FEE_BUDGET_STROOPS),
      ),
    ),
    rateLimitPerMinute: positiveInt(env.RELAYER_RATE_LIMIT_PER_MINUTE, 10, 600),
    keypair: null,
  };
  const declaredPublic = env.RELAYER_PUBLIC_KEY?.trim() || null;
  if (declaredPublic && StrKey.isValidEd25519PublicKey(declaredPublic)) {
    base.relayerPublicKey = declaredPublic;
  }
  const secret = env.RELAYER_SECRET_KEY?.trim();
  if (!secret) return base;
  let keypair: Keypair;
  try {
    keypair = Keypair.fromSecret(secret);
  } catch {
    // e.g. the .env.example placeholder. Labelled, value never echoed.
    return { ...base, reason: "relayer_misconfigured" };
  }
  if (base.relayerPublicKey && base.relayerPublicKey !== keypair.publicKey()) {
    return { ...base, reason: "relayer_misconfigured" };
  }
  return {
    ...base,
    configured: true,
    reason: "ok",
    relayerPublicKey: keypair.publicKey(),
    keypair,
  };
}

// ---------- Idempotency registry ----------

export type SubmissionState =
  | "in_flight"
  | "submitted"
  | "failed_on_chain"
  | "rejected"
  | "unknown";

export interface SubmissionResult {
  status: "submitted" | "failed_on_chain" | "rejected" | "unknown" | "in_progress";
  txHash: string;
  explorerUrl: string | null;
  ledger: number | null;
  refusal: DecodedRefusal | null;
  code: string | null;
  message: string;
  duplicate: boolean;
}

export interface SubmissionRecord {
  key: string;
  fingerprint: string;
  envelopeHash: string;
  state: SubmissionState;
  result: SubmissionResult | null;
  createdAt: number;
  updatedAt: number;
}

export type ClaimOutcome =
  | { kind: "claimed"; record: SubmissionRecord }
  | { kind: "duplicate"; record: SubmissionRecord }
  | { kind: "conflict"; record: SubmissionRecord; reason: string }
  | { kind: "unavailable"; reason: string };

export interface IdempotencyRegistry {
  claim(input: {
    key: string;
    fingerprint: string;
    envelopeHash: string;
  }): Promise<ClaimOutcome>;
  complete(key: string, state: SubmissionState, result: SubmissionResult): Promise<void>;
  /** Release a claim that provably never reached submission (budget/rate). */
  release(key: string): Promise<void>;
  get(key: string): Promise<SubmissionRecord | undefined>;
}

export function intentFingerprint(intent: PaymentIntent): string {
  const canonical = [
    intent.network,
    intent.purpose,
    intent.smartAccount,
    intent.seller,
    intent.token,
    intent.amountStroops,
    intent.signedEnvelopeXdr,
  ].join("|");
  return createHash("sha256").update(canonical).digest("hex");
}

export class InMemoryIdempotencyRegistry implements IdempotencyRegistry {
  private byKey = new Map<string, SubmissionRecord>();
  private byEnvelope = new Map<string, string>(); // envelopeHash -> key
  constructor(
    private opts: { ttlMs?: number; maxEntries?: number; now?: () => number } = {},
  ) {}

  private prune(now: number): void {
    const ttl = this.opts.ttlMs ?? 24 * 60 * 60 * 1000;
    for (const [key, record] of this.byKey) {
      const terminal =
        record.state === "submitted" ||
        record.state === "failed_on_chain" ||
        record.state === "rejected";
      // in_flight/unknown records are never pruned: forgetting them
      // could allow a double submission.
      if (terminal && now - record.updatedAt > ttl) {
        this.byKey.delete(key);
        if (this.byEnvelope.get(record.envelopeHash) === key) {
          this.byEnvelope.delete(record.envelopeHash);
        }
      }
    }
  }

  async claim(input: {
    key: string;
    fingerprint: string;
    envelopeHash: string;
  }): Promise<ClaimOutcome> {
    const now = this.opts.now?.() ?? Date.now();
    this.prune(now);
    const existing = this.byKey.get(input.key);
    if (existing) {
      if (existing.fingerprint !== input.fingerprint) {
        return {
          kind: "conflict",
          record: existing,
          reason: "idempotency key already used with a different envelope/intent",
        };
      }
      return { kind: "duplicate", record: existing };
    }
    const envelopeKey = this.byEnvelope.get(input.envelopeHash);
    if (envelopeKey && envelopeKey !== input.key) {
      const record = this.byKey.get(envelopeKey);
      if (record) return { kind: "duplicate", record };
    }
    if (this.byKey.size >= (this.opts.maxEntries ?? 10_000)) {
      return { kind: "unavailable", reason: "idempotency registry at capacity" };
    }
    const record: SubmissionRecord = {
      key: input.key,
      fingerprint: input.fingerprint,
      envelopeHash: input.envelopeHash,
      state: "in_flight",
      result: null,
      createdAt: now,
      updatedAt: now,
    };
    this.byKey.set(input.key, record);
    this.byEnvelope.set(input.envelopeHash, input.key);
    return { kind: "claimed", record };
  }

  async complete(
    key: string,
    state: SubmissionState,
    result: SubmissionResult,
  ): Promise<void> {
    const record = this.byKey.get(key);
    if (!record) return;
    record.state = state;
    record.result = result;
    record.updatedAt = this.opts.now?.() ?? Date.now();
  }

  async release(key: string): Promise<void> {
    const record = this.byKey.get(key);
    if (record && record.state === "in_flight") {
      this.byKey.delete(key);
      if (this.byEnvelope.get(record.envelopeHash) === key) {
        this.byEnvelope.delete(record.envelopeHash);
      }
    }
  }

  async get(key: string): Promise<SubmissionRecord | undefined> {
    return this.byKey.get(key);
  }
}

// ---------- Rate limit + demo budget ----------

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export class SlidingWindowRateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private opts: { limit: number; windowMs?: number }) {}

  checkAndRecord(bucket: string, now = Date.now()): RateLimitDecision {
    const windowMs = this.opts.windowMs ?? 60_000;
    const recent = (this.hits.get(bucket) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= this.opts.limit) {
      this.hits.set(bucket, recent);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(0, windowMs - (now - recent[0])),
      };
    }
    recent.push(now);
    this.hits.set(bucket, recent);
    return { allowed: true, remaining: this.opts.limit - recent.length, retryAfterMs: 0 };
  }
}

export interface BudgetReservation {
  commit(): void;
  release(): void;
}

/** Daily demo budget: submission count + total fee stroops, UTC day. */
export class DemoBudgetGuard {
  private day = "";
  private submissions = 0;
  private feeStroops = 0n;
  constructor(
    private opts: { maxSubmissions: number; maxFeeStroops: bigint },
  ) {}

  private rollDay(now: Date): void {
    const day = now.toISOString().slice(0, 10);
    if (day !== this.day) {
      this.day = day;
      this.submissions = 0;
      this.feeStroops = 0n;
    }
  }

  tryReserve(feeStroops: bigint, now = new Date()): BudgetReservation | null {
    this.rollDay(now);
    if (this.submissions + 1 > this.opts.maxSubmissions) return null;
    if (this.feeStroops + feeStroops > this.opts.maxFeeStroops) return null;
    this.submissions += 1;
    this.feeStroops += feeStroops;
    let settled = false;
    return {
      commit: () => {
        settled = true; // reservation already counted; fee may be charged
      },
      release: () => {
        if (settled) return;
        settled = true;
        this.submissions = Math.max(0, this.submissions - 1);
        this.feeStroops =
          this.feeStroops > feeStroops ? this.feeStroops - feeStroops : 0n;
      },
    };
  }

  snapshot(now = new Date()): { day: string; submissions: number; feeStroops: string } {
    this.rollDay(now);
    return {
      day: this.day,
      submissions: this.submissions,
      feeStroops: this.feeStroops.toString(),
    };
  }
}

// ---------- Submission ----------

export type SubmitterOutcome =
  | { outcome: "success" | "failed_on_chain"; hash: string; ledger?: number; refusalCode?: number | null }
  | { outcome: "rejected"; hash: string; code: string; message: string };

export type EnvelopeSubmitter = (
  tx: Transaction | FeeBumpTransaction,
) => Promise<SubmitterOutcome>;

export interface RelayerDeps {
  config: RelayerConfig;
  registry: IdempotencyRegistry;
  budget: DemoBudgetGuard;
  rateLimiter?: SlidingWindowRateLimiter;
  submitter?: EnvelopeSubmitter;
  nowSeconds?: number;
  /** Alert sink: codes/hash only, no PII. */
  onAlert?: (event: {
    type: "relayer_failure" | "refusal" | "budget" | "system";
    severity: "info" | "warn" | "critical";
    code: string;
    txHash?: string;
    refusalCode?: number;
  }) => void;
}

export type RelayOutcome =
  | { ok: true; httpStatus: 200 | 202; result: SubmissionResult; summary: EnvelopeSummary }
  | {
      ok: false;
      httpStatus: 400 | 409 | 422 | 429 | 502 | 503;
      code: string;
      message: string;
      issues?: string[];
      retryAfterMs?: number;
    };

function resultFromRecord(record: SubmissionRecord, network: StellarNetworkName): SubmissionResult {
  if (record.result) return { ...record.result, duplicate: true };
  return {
    status: "in_progress",
    txHash: record.envelopeHash,
    explorerUrl: explorerTxUrlOrNull(record.envelopeHash, network),
    ledger: null,
    refusal: null,
    code: null,
    message: "submission already in flight for this idempotency key",
    duplicate: true,
  };
}

/**
 * Validate, guard, claim, fee-sign and submit one payment intent.
 * The only signature added here is the relayer's fee/source or
 * fee-bump wrapper signature, after the envelope guard passes.
 */
export async function relayPayment(
  input: unknown,
  deps: RelayerDeps,
  rateBucket?: string,
): Promise<RelayOutcome> {
  const validation = validatePaymentIntent(input);
  if (!validation.ok) {
    return {
      ok: false,
      httpStatus: 400,
      code: "invalid_intent",
      message: "payment intent failed validation",
      issues: validation.issues,
    };
  }
  const intent = validation.intent;
  const { config } = deps;
  if (config.reason === "network_mismatch" || intent.network !== config.network) {
    return {
      ok: false,
      httpStatus: 503,
      code: "network_mismatch",
      message: `relayer is configured for ${config.network}; intent/endpoint network does not match — nothing was submitted`,
    };
  }
  if (!config.configured || !config.keypair || !config.relayerPublicKey) {
    return {
      ok: false,
      httpStatus: 503,
      code: config.reason,
      message:
        "relayer not configured on this deployment (RELAYER_SECRET_KEY unset or invalid); nothing was submitted and the idempotency key was not claimed",
    };
  }
  const inspection = inspectEnvelope(intent, {
    relayerPublicKey: config.relayerPublicKey,
    nowSeconds: deps.nowSeconds,
  });
  if (!inspection.ok) {
    return {
      ok: false,
      httpStatus: 422,
      code: inspection.code,
      message: inspection.message,
    };
  }
  const { summary, tx } = inspection;
  if (deps.rateLimiter && rateBucket) {
    const decision = deps.rateLimiter.checkAndRecord(rateBucket);
    if (!decision.allowed) {
      return {
        ok: false,
        httpStatus: 429,
        code: "rate_limited",
        message: "too many relay requests; retry later",
        retryAfterMs: decision.retryAfterMs,
      };
    }
  }
  const claim = await deps.registry.claim({
    key: intent.idempotencyKey,
    fingerprint: intentFingerprint(intent),
    envelopeHash: summary.txHash,
  });
  if (claim.kind === "conflict") {
    return { ok: false, httpStatus: 409, code: "idempotency_conflict", message: claim.reason };
  }
  if (claim.kind === "unavailable") {
    return { ok: false, httpStatus: 503, code: "registry_unavailable", message: claim.reason };
  }
  if (claim.kind === "duplicate") {
    const result = resultFromRecord(claim.record, config.network);
    return {
      ok: true,
      httpStatus: result.status === "in_progress" ? 202 : 200,
      result,
      summary,
    };
  }
  const reservation = deps.budget.tryReserve(BigInt(summary.feeStroops));
  if (!reservation) {
    await deps.registry.release(intent.idempotencyKey);
    deps.onAlert?.({ type: "budget", severity: "warn", code: "demo_budget_exhausted" });
    return {
      ok: false,
      httpStatus: 429,
      code: "demo_budget_exhausted",
      message: "daily demo submission/fee budget exhausted; nothing was submitted",
    };
  }
  // Fee-only signature. Principal auth was pre-signed and guard-checked.
  if (summary.relayerSignaturePending) tx.sign(config.keypair);
  const submitter = deps.submitter ?? createRpcSubmitter(config.rpcUrl);
  let outcome: SubmitterOutcome;
  try {
    outcome = await submitter(tx);
  } catch {
    // Ambiguous: the tx may have landed. Record unknown and never
    // resubmit this key/envelope; the hash lets anyone check on-chain.
    reservation.commit();
    const result: SubmissionResult = {
      status: "unknown",
      txHash: summary.txHash,
      explorerUrl: explorerTxUrlOrNull(summary.txHash, config.network),
      ledger: null,
      refusal: null,
      code: "submission_unknown",
      message:
        "submission outcome unknown (network error after send); not resubmitted — check the hash on the explorer",
      duplicate: false,
    };
    await deps.registry.complete(intent.idempotencyKey, "unknown", result);
    deps.onAlert?.({
      type: "relayer_failure",
      severity: "critical",
      code: "submission_unknown",
      txHash: summary.txHash,
    });
    return { ok: true, httpStatus: 202, result, summary };
  }
  if (outcome.outcome === "rejected") {
    reservation.release();
    const result: SubmissionResult = {
      status: "rejected",
      txHash: outcome.hash || summary.txHash,
      explorerUrl: explorerTxUrlOrNull(outcome.hash || summary.txHash, config.network),
      ledger: null,
      refusal: null,
      code: outcome.code,
      message: outcome.message,
      duplicate: false,
    };
    await deps.registry.complete(intent.idempotencyKey, "rejected", result);
    deps.onAlert?.({
      type: "relayer_failure",
      severity: "warn",
      code: outcome.code,
      txHash: result.txHash,
    });
    return { ok: false, httpStatus: 502, code: outcome.code, message: outcome.message };
  }
  reservation.commit();
  const failed = outcome.outcome === "failed_on_chain";
  const refusal =
    failed && outcome.refusalCode != null ? decodeRefusal(outcome.refusalCode) : null;
  const result: SubmissionResult = {
    status: failed ? "failed_on_chain" : "submitted",
    txHash: outcome.hash,
    explorerUrl: explorerTxUrlOrNull(outcome.hash, config.network),
    ledger: outcome.ledger ?? null,
    refusal,
    code: failed ? "refused_on_chain" : null,
    message: failed
      ? refusal
        ? `submitted and refused on-chain: ${refusal.title} (code ${refusal.code}); hash is the public proof`
        : "submitted and failed on-chain; hash is the public proof, refusal reason not decoded"
      : `submitted on ${config.network}`,
    duplicate: false,
  };
  await deps.registry.complete(
    intent.idempotencyKey,
    failed ? "failed_on_chain" : "submitted",
    result,
  );
  if (failed) {
    deps.onAlert?.({
      type: "refusal",
      severity: "info",
      code: refusal ? `refusal_${refusal.code}` : "refusal_undecoded",
      txHash: outcome.hash,
      refusalCode: refusal?.code ?? undefined,
    });
  }
  return { ok: true, httpStatus: 200, result, summary };
}

// ---------- RPC submitter (default) ----------

/**
 * Best-effort refusal-code extraction from diagnostic/contract events.
 *
 * `@stellar/stellar-sdk` `rpc.Server.getTransaction` already parses
 * `diagnosticEventsXdr` into `xdr.DiagnosticEvent[]` objects (and
 * `events.contractEventsXdr` into `xdr.ContractEvent[][]`) despite the
 * `Xdr` suffix — they are NOT base64 strings. The previous version cast
 * them to `string[]` and fed the objects to `fromXDR`, which threw, so
 * every submitted refusal decoded to `refusal: null` and its proof row
 * was dropped. Accept parsed XDR objects, base64 strings (raw RPC /
 * older SDK shapes), nested contract-event arrays, and plain diagnostic
 * text. A known HouseRules refusal code wins over an unrelated contract
 * error seen earlier in the same event stream; an unknown contract code
 * is still returned so callers can label it undecoded, never guessed.
 */
export function refusalCodeFromDiagnostics(
  events: ReadonlyArray<unknown> | undefined | null,
): number | null {
  if (!events) return null;
  const codes: number[] = [];
  for (const event of events) collectContractErrorCodes(event, codes);
  return codes.find(isKnownRefusalCode) ?? codes[0] ?? null;
}

function collectContractErrorCodes(
  node: unknown,
  codes: number[],
  depth = 0,
  seen: WeakSet<object> = new WeakSet(),
): void {
  if (depth > 16 || node === null || node === undefined) return;
  if (typeof node === "string") {
    // Base64 DiagnosticEvent/ContractEvent XDR, or diagnostic text
    // such as "Error(Contract, #4108)".
    for (const parse of [
      () => xdr.DiagnosticEvent.fromXDR(node, "base64"),
      () => xdr.ContractEvent.fromXDR(node, "base64"),
    ]) {
      try {
        collectContractErrorCodes(parse(), codes, depth + 1, seen);
        return;
      } catch {
        // Try the next shape, then plain text below.
      }
    }
    const code = extractRefusalCode(node);
    if (code !== null) codes.push(code);
    return;
  }
  if (typeof node !== "object") return;
  if (seen.has(node) || Buffer.isBuffer(node) || node instanceof Uint8Array) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) collectContractErrorCodes(item, codes, depth + 1, seen);
    return;
  }
  const record = node as Record<string, unknown>;
  // Parsed ScVal error: { type: "scvError", error: ScErrorContract }.
  // Parsed ScError contract variant: { type: "sceContract", contractCode }.
  // Tolerate method-style accessors from older js-xdr shapes too.
  const errorRecord =
    record.type === "scvError"
      ? (record.error as Record<string, unknown> | undefined)
      : record.type === "sceContract"
        ? record
        : undefined;
  if (errorRecord) {
    const raw =
      typeof errorRecord.contractCode === "function"
        ? (errorRecord.contractCode as () => unknown).call(errorRecord)
        : errorRecord.contractCode;
    const code = Number(raw);
    if (Number.isInteger(code) && code > 0) codes.push(code);
  }
  for (const value of Object.values(record)) {
    if (value && typeof value === "object") {
      collectContractErrorCodes(value, codes, depth + 1, seen);
    } else if (typeof value === "string") {
      // Diagnostic topic/data strings can carry "Error(Contract, #4108)".
      // Require the explicit #code form here so unrelated numbers in
      // symbols/addresses are never misread as a refusal.
      const match = value.match(/#\s*(\d{3,6})\b/);
      if (match && isKnownRefusalCode(Number(match[1]))) {
        codes.push(Number(match[1]));
      }
    }
  }
}

/**
 * Submit via Soroban RPC and poll briefly. Throws on ambiguous
 * outcomes (caller records "unknown", never resubmits). A definite
 * send ERROR (bad seq/auth/fee) is a rejection, not a landed tx.
 */
export function createRpcSubmitter(
  rpcUrl: string,
  opts: { pollAttempts?: number; pollDelayMs?: number } = {},
): EnvelopeSubmitter {
  const server = new rpc.Server(rpcUrl);
  return async (tx) => {
    const sent = await server.sendTransaction(tx);
    if (sent.status === "ERROR") {
      return {
        outcome: "rejected",
        hash: sent.hash,
        code: "send_error",
        message: "RPC rejected the transaction before inclusion (check sequence/auth/fee)",
      };
    }
    const attempts = opts.pollAttempts ?? 12;
    const delay = opts.pollDelayMs ?? 1500;
    for (let i = 0; i < attempts; i++) {
      const got = await server.getTransaction(sent.hash);
      if (got.status === "SUCCESS") {
        return { outcome: "success", hash: sent.hash, ledger: got.ledger };
      }
      if (got.status === "FAILED") {
        // The SDK returns these already parsed as XDR objects despite
        // the `Xdr` suffix; never cast them to base64 strings.
        return {
          outcome: "failed_on_chain",
          hash: sent.hash,
          ledger: got.ledger,
          refusalCode: refusalCodeFromDiagnostics([
            ...(got.diagnosticEventsXdr ?? []),
            ...(got.events?.contractEventsXdr ?? []),
          ]),
        };
      }
      await new Promise((r) => setTimeout(r, delay));
    }
    throw new Error(`transaction ${sent.hash} not found after polling`);
  };
}

