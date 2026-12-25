/**
 * HouseRules core domain — shared types and locked product constants.
 *
 * Family-first delegated spending: the payer is the sole owner of the
 * household funds; a spender is a delegate who may only pay payer-approved
 * sellers, under a rolling cap, before an expiry, and the payer can pause
 * or revoke instantly. Revenue is a payer-paid monthly subscription only —
 * never a percentage of any payment, never charged to sellers. A seller
 * bears their own chosen exit fee; HouseRules adds no exit fee.
 *
 * Testnet only. Amounts in this layer are integer kobo (naira-equivalent
 * accounting); the on-chain asset is testnet USDC and a claim balance is
 * dollars in the seller's on-chain claim address, never naira in a
 * bank/OPay account. No secrets and no PII beyond first name / role belong
 * in any core record.
 */

export type StellarNetworkName = "testnet" | "mainnet";
export type StellarNetwork = StellarNetworkName;

export type HouseholdId = string;
export type MemberId = string;
export type SellerId = string;
export type EventId = string;

/** The payer owns the funds; the spender is a revocable delegate. */
export type MemberRole = "payer" | "spender";

export type PlanTier = "family" | "business";

/** Locked subscription anchors, paid monthly by the payer only. */
export const SUBSCRIPTION_KOBO: Record<PlanTier, number> = {
  family: 150_000, // ₦1,500 / month
  business: 500_000, // ₦5,000 / month
};

/** Spenders included per plan (family-first; SME staff/runner on business). */
export const MAX_SPENDERS: Record<PlanTier, number> = {
  family: 1,
  business: 3,
};

/**
 * HouseRules takes no percentage and no per-payment fee, from anyone.
 * The only revenue is SUBSCRIPTION_KOBO, charged to the payer.
 */
export const HOUSE_RULES_PAYMENT_FEE_KOBO = 0;
export const HOUSE_RULES_EXIT_FEE_KOBO = 0;

export function subscriptionKobo(tier: PlanTier): number {
  return SUBSCRIPTION_KOBO[tier];
}

/**
 * How a proof row / record may be shown outside the household.
 * - public_named: seller name may appear on the public proof page.
 * - public_anonymous: proof is public, seller shown generically.
 * - household_only: never shown publicly.
 */
export type ConsentTier = "public_named" | "public_anonymous" | "household_only";
export const CONSENT_TIERS: readonly ConsentTier[] = [
  "public_named",
  "public_anonymous",
  "household_only",
];

// ---------------------------------------------------------------------------
// Money: integer kobo only, never floats.
// ---------------------------------------------------------------------------

export function isKobo(value: number): boolean {
  return Number.isSafeInteger(value);
}

export function assertKobo(value: number, field = "amountKobo"): void {
  if (!isKobo(value)) throw new CoreError("invalid_amount", `${field} must be integer kobo`);
}

export function assertPositiveKobo(value: number, field = "amountKobo"): void {
  assertKobo(value, field);
  if (value <= 0) throw new CoreError("invalid_amount", `${field} must be positive`);
}

export function assertNonNegativeKobo(value: number, field = "amountKobo"): void {
  assertKobo(value, field);
  if (value < 0) throw new CoreError("invalid_amount", `${field} must not be negative`);
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type CoreErrorCode =
  | "invalid_amount"
  | "invalid_input"
  | "invalid_time"
  | "not_payer"
  | "household_closed"
  | "household_paused"
  | "member_not_found"
  | "member_exists"
  | "spender_limit_reached"
  | "invalid_member_transition"
  | "seller_not_found"
  | "seller_exists"
  | "invalid_seller_transition"
  | "rules_not_set"
  | "rules_expired"
  | "insufficient_balance"
  | "over_cap"
  | "unapproved_seller"
  | "spender_not_active"
  | "idempotency_conflict"
  | "intent_not_found"
  | "invalid_intent_transition"
  | "invalid_proof_row"
  | "invalid_ledger_entry"
  | "insufficient_claim_balance";

export class CoreError extends Error {
  readonly code: CoreErrorCode;
  constructor(code: CoreErrorCode, message: string) {
    super(message);
    this.name = "CoreError";
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Small shared validators (pure; zod mirrors these at API boundaries)
// ---------------------------------------------------------------------------

export function assertId(value: string, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new CoreError("invalid_input", `${field} must be a non-empty id`);
  }
  if (value.length > 128) throw new CoreError("invalid_input", `${field} is too long`);
  return value;
}

/** First name / role only — never full names, phone numbers, or account ids. */
export function assertFirstName(value: string, field = "firstName"): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) throw new CoreError("invalid_input", `${field} must be a non-empty first name`);
  if (name.length > 40) throw new CoreError("invalid_input", `${field} is too long`);
  if (/\d{7,}/.test(name)) {
    throw new CoreError("invalid_input", `${field} must not contain a phone/account number`);
  }
  return name;
}

/** Parse an ISO timestamp to epoch ms, refusing garbage instead of guessing. */
export function parseTimeMs(iso: string, field = "now"): number {
  const ms = typeof iso === "string" ? Date.parse(iso) : NaN;
  if (Number.isNaN(ms)) throw new CoreError("invalid_time", `${field} must be an ISO timestamp`);
  return ms;
}

export function toIso(ms: number): string {
  return new Date(ms).toISOString();
}

/** Stellar transaction hashes are 32 bytes, shown as 64 lowercase hex chars. */
export function isTxHash(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export function assertTxHash(value: string, field = "txHash"): string {
  if (!isTxHash(value)) {
    throw new CoreError("invalid_input", `${field} must be a 64-char lowercase hex transaction hash`);
  }
  return value;
}
