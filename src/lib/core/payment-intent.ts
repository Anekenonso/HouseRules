/**
 * Payment intents and idempotency.
 *
 * A spender tap must never become two payments because of a retry, a
 * double-tap, or a flaky network. The client generates one nonce per
 * intended payment and reuses it on every retry; the idempotency key is
 * derived deterministically from (household, spender, seller, amount,
 * nonce). The dedupe store claims a key exactly once: a replay with the
 * same payload returns the original record, and the same key with a
 * different payload is a conflict that must be refused, never merged.
 *
 * The note is deliberately excluded from the key: rewording a note on
 * retry is the same payment, and the originally claimed record wins.
 */

import { sha256Hex } from "./hash";
import {
  CoreError,
  assertId,
  assertPositiveKobo,
  assertTxHash,
  parseTimeMs,
  type HouseholdId,
  type MemberId,
  type SellerId,
} from "./types";

/** Shared API contract — do not rename fields. */
export interface PaymentIntent {
  idempotencyKey: string;
  householdId: HouseholdId;
  spenderId: MemberId;
  sellerId: SellerId;
  amountKobo: number;
  note?: string;
}

export type PaymentIntentStatus =
  | "created"
  | "submitted"
  | "confirmed"
  | "refused"
  | "failed";

export interface PaymentIntentRecord extends PaymentIntent {
  status: PaymentIntentStatus;
  /** Set only once a transaction was actually submitted on-chain. */
  txHash: string | null;
  refusalReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export const IDEMPOTENCY_KEY_PREFIX = "hrpay_";
export const MAX_NOTE_LENGTH = 140;

export interface DeriveIdempotencyKeyInput {
  householdId: HouseholdId;
  spenderId: MemberId;
  sellerId: SellerId;
  amountKobo: number;
  /** One nonce per intended payment, reused verbatim on every retry. */
  clientNonce: string;
}

export function deriveIdempotencyKey(input: DeriveIdempotencyKeyInput): string {
  assertId(input.householdId, "householdId");
  assertId(input.spenderId, "spenderId");
  assertId(input.sellerId, "sellerId");
  assertPositiveKobo(input.amountKobo);
  if (typeof input.clientNonce !== "string" || input.clientNonce.trim().length < 8) {
    throw new CoreError(
      "invalid_input",
      "clientNonce must be at least 8 characters and reused on retry",
    );
  }
  const canonical = [
    "houserules:payment-intent:v1",
    `household=${input.householdId}`,
    `spender=${input.spenderId}`,
    `seller=${input.sellerId}`,
    `amountKobo=${input.amountKobo}`,
    `nonce=${input.clientNonce}`,
  ].join("|");
  return `${IDEMPOTENCY_KEY_PREFIX}${sha256Hex(canonical)}`;
}

export function isIdempotencyKey(value: string): boolean {
  return new RegExp(`^${IDEMPOTENCY_KEY_PREFIX}[0-9a-f]{64}$`).test(value);
}

function normalizeNote(note: string | undefined): string | undefined {
  if (note === undefined) return undefined;
  const trimmed = note.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > MAX_NOTE_LENGTH) {
    throw new CoreError("invalid_input", `note must be at most ${MAX_NOTE_LENGTH} characters`);
  }
  return trimmed;
}

export type CreatePaymentIntentInput =
  | (Omit<PaymentIntent, "idempotencyKey"> & { clientNonce: string })
  | PaymentIntent;

export function createPaymentIntent(input: CreatePaymentIntentInput): PaymentIntent {
  assertId(input.householdId, "householdId");
  assertId(input.spenderId, "spenderId");
  assertId(input.sellerId, "sellerId");
  assertPositiveKobo(input.amountKobo);
  const note = normalizeNote(input.note);
  let idempotencyKey: string;
  if ("idempotencyKey" in input && input.idempotencyKey) {
    if (!isIdempotencyKey(input.idempotencyKey)) {
      throw new CoreError("invalid_input", "idempotencyKey must be hrpay_ + 64 hex chars");
    }
    idempotencyKey = input.idempotencyKey;
  } else if ("clientNonce" in input) {
    idempotencyKey = deriveIdempotencyKey(input);
  } else {
    throw new CoreError("invalid_input", "supply clientNonce or a derived idempotencyKey");
  }
  const intent: PaymentIntent = {
    idempotencyKey,
    householdId: input.householdId,
    spenderId: input.spenderId,
    sellerId: input.sellerId,
    amountKobo: input.amountKobo,
  };
  if (note !== undefined) intent.note = note;
  return intent;
}

/** Payload fingerprint for conflict detection (note excluded, as in the key). */
export function intentFingerprint(intent: PaymentIntent): string {
  return sha256Hex(
    [
      "houserules:payment-intent-fingerprint:v1",
      intent.householdId,
      intent.spenderId,
      intent.sellerId,
      String(intent.amountKobo),
    ].join("|"),
  );
}

// ---------------------------------------------------------------------------
// Dedupe store
// ---------------------------------------------------------------------------

export interface ClaimResult {
  record: PaymentIntentRecord;
  /** True only for the first claim of this key. */
  created: boolean;
}

/**
 * Storage contract for intent dedupe. The database implementation must
 * claim atomically (unique constraint on idempotency_key + insert-or-read)
 * so concurrent retries cannot both create. Implementations must reject a
 * claim whose payload differs from the stored one with
 * CoreError("idempotency_conflict").
 */
export interface IntentDedupeStore {
  claim(intent: PaymentIntent, now: string): Promise<ClaimResult>;
  get(idempotencyKey: string): Promise<PaymentIntentRecord | null>;
  markSubmitted(idempotencyKey: string, txHash: string, now: string): Promise<PaymentIntentRecord>;
  markConfirmed(idempotencyKey: string, txHash: string, now: string): Promise<PaymentIntentRecord>;
  /**
   * Refused before submission (simulated: txHash null) or by a deliberately
   * submitted failed transaction (txHash set). Never invent a hash.
   */
  markRefused(
    idempotencyKey: string,
    refusalReason: string,
    now: string,
    txHash?: string | null,
  ): Promise<PaymentIntentRecord>;
  markFailed(idempotencyKey: string, reason: string, now: string): Promise<PaymentIntentRecord>;
  listByHousehold(householdId: HouseholdId): Promise<PaymentIntentRecord[]>;
}

const TERMINAL: ReadonlySet<PaymentIntentStatus> = new Set(["confirmed", "refused", "failed"]);

/** In-memory store for tests/demo. Not durable; production uses the DB. */
export class InMemoryIntentDedupeStore implements IntentDedupeStore {
  private readonly records = new Map<string, PaymentIntentRecord>();
  private readonly fingerprints = new Map<string, string>();

  async claim(intent: PaymentIntent, now: string): Promise<ClaimResult> {
    parseTimeMs(now);
    const validated = createPaymentIntent(intent);
    const existing = this.records.get(validated.idempotencyKey);
    if (existing) {
      if (this.fingerprints.get(validated.idempotencyKey) !== intentFingerprint(validated)) {
        throw new CoreError(
          "idempotency_conflict",
          "idempotency key was already used for a different payment",
        );
      }
      return { record: { ...existing }, created: false };
    }
    const record: PaymentIntentRecord = {
      ...validated,
      status: "created",
      txHash: null,
      refusalReason: null,
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(record.idempotencyKey, record);
    this.fingerprints.set(record.idempotencyKey, intentFingerprint(validated));
    return { record: { ...record }, created: true };
  }

  async get(idempotencyKey: string): Promise<PaymentIntentRecord | null> {
    const record = this.records.get(idempotencyKey);
    return record ? { ...record } : null;
  }

  private mustGet(idempotencyKey: string): PaymentIntentRecord {
    const record = this.records.get(idempotencyKey);
    if (!record) throw new CoreError("intent_not_found", "no payment intent for that key");
    return record;
  }

  private transition(
    idempotencyKey: string,
    now: string,
    apply: (record: PaymentIntentRecord) => void,
  ): PaymentIntentRecord {
    parseTimeMs(now);
    const record = this.mustGet(idempotencyKey);
    if (TERMINAL.has(record.status)) {
      throw new CoreError(
        "invalid_intent_transition",
        `a ${record.status} intent cannot change state`,
      );
    }
    apply(record);
    record.updatedAt = now;
    return { ...record };
  }

  async markSubmitted(
    idempotencyKey: string,
    txHash: string,
    now: string,
  ): Promise<PaymentIntentRecord> {
    assertTxHash(txHash);
    return this.transition(idempotencyKey, now, (record) => {
      if (record.status === "submitted" && record.txHash !== txHash) {
        throw new CoreError(
          "invalid_intent_transition",
          "intent already submitted with a different hash; resubmit the same envelope",
        );
      }
      record.status = "submitted";
      record.txHash = txHash;
    });
  }

  async markConfirmed(
    idempotencyKey: string,
    txHash: string,
    now: string,
  ): Promise<PaymentIntentRecord> {
    assertTxHash(txHash);
    return this.transition(idempotencyKey, now, (record) => {
      if (record.txHash && record.txHash !== txHash) {
        throw new CoreError(
          "invalid_intent_transition",
          "confirmed hash does not match the submitted hash",
        );
      }
      record.status = "confirmed";
      record.txHash = txHash;
    });
  }

  async markRefused(
    idempotencyKey: string,
    refusalReason: string,
    now: string,
    txHash: string | null = null,
  ): Promise<PaymentIntentRecord> {
    if (!refusalReason?.trim()) {
      throw new CoreError("invalid_input", "refusalReason is required");
    }
    if (txHash !== null) assertTxHash(txHash);
    return this.transition(idempotencyKey, now, (record) => {
      if (record.txHash && txHash && record.txHash !== txHash) {
        throw new CoreError(
          "invalid_intent_transition",
          "refusal hash does not match the submitted hash",
        );
      }
      record.status = "refused";
      record.refusalReason = refusalReason;
      // A simulated refusal keeps txHash null — it is not rejection proof.
      record.txHash = txHash ?? record.txHash;
    });
  }

  async markFailed(
    idempotencyKey: string,
    reason: string,
    now: string,
  ): Promise<PaymentIntentRecord> {
    if (!reason?.trim()) throw new CoreError("invalid_input", "failure reason is required");
    return this.transition(idempotencyKey, now, (record) => {
      record.status = "failed";
      record.refusalReason = reason;
    });
  }

  async listByHousehold(householdId: HouseholdId): Promise<PaymentIntentRecord[]> {
    return [...this.records.values()]
      .filter((r) => r.householdId === householdId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((r) => ({ ...r }));
  }
}
