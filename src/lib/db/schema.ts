import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type {
  ConsentTier,
  HouseholdStatus,
  MemberRole,
  MemberStatus,
  PaymentIntentStatus,
  PlanTier,
  SellerKind,
  SellerStatus,
} from "../core";

/**
 * HouseRules persistence. Every chain row carries its network; new rows
 * default to mainnet (migration 0002) and app code always writes the
 * active network explicitly, so a testnet deployment still writes
 * testnet rows. Text ids, timestamptz everywhere, and
 * no secrets or PII beyond first name / role: no keys, tokens, phone
 * numbers, bank/OPay account numbers, or full names in any table.
 * Money columns are integer kobo (naira-equivalent accounting).
 */

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date());

export const households = pgTable("households", {
  id: text("id").primaryKey(),
  planTier: text("plan_tier").$type<PlanTier>().notNull(),
  status: text("status").$type<HouseholdStatus>().notNull().default("active"),
  /** Sole owner; members row with role "payer". */
  payerId: text("payer_id").notNull(),
  balanceKobo: bigint("balance_kobo", { mode: "number" }).notNull().default(0),
  totalSweptKobo: bigint("total_swept_kobo", { mode: "number" }).notNull().default(0),
  // Spending rules (null until the payer sets them).
  capKobo: bigint("cap_kobo", { mode: "number" }),
  capWindowHours: integer("cap_window_hours"),
  rulesExpiresAt: timestamp("rules_expires_at", { withTimezone: true }),
  rulesUpdatedAt: timestamp("rules_updated_at", { withTimezone: true }),
  network: text("network")
    .$type<"testnet" | "mainnet">()
    .notNull()
    .default("mainnet"),
  pilotApproved: boolean("pilot_approved").notNull().default(false),
  // Real chain state (null until activation deploys the account).
  smartAccount: text("smart_account"),
  token: text("token"),
  capStroops: text("cap_stroops"),
  spenderRuleId: integer("spender_rule_id"),
  deployTxHash: text("deploy_tx_hash"),
  fundTxHash: text("fund_tx_hash"),
  chainStatus: text("chain_status")
    .$type<"draft" | "active" | "paused" | "revoked">()
    .notNull()
    .default("draft"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const members = pgTable(
  "members",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id),
    role: text("role").$type<MemberRole>().notNull(),
    /** First name / role only. */
    firstName: text("first_name").notNull(),
    status: text("status").$type<MemberStatus>().notNull().default("invited"),
    invitedAt: timestamp("invited_at", { withTimezone: true }).defaultNow().notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    signerKind: text("signer_kind").$type<"passkey" | "pin-ed25519">(),
    signerPublicKey: text("signer_public_key"),
    credentialId: text("credential_id"),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("members_household_idx").on(t.householdId)],
);

export const sellers = pgTable(
  "sellers",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id),
    displayName: text("display_name").notNull(),
    kind: text("kind").$type<SellerKind>().notNull(),
    status: text("status").$type<SellerStatus>().notNull().default("cooling"),
    /** Payable ceiling while cooling (first-payment cap). */
    firstPaymentCapKobo: bigint("first_payment_cap_kobo", { mode: "number" }).notNull(),
    coolingUntil: timestamp("cooling_until", { withTimezone: true }).notNull(),
    /** Claim enrolment completed (seller holds their own key; no secret stored). */
    claimEnrolled: boolean("claim_enrolled").notNull().default(false),
    claimAddress: text("claim_address"),
    signerKind: text("signer_kind").$type<"passkey" | "pin-ed25519">(),
    signerPublicKey: text("signer_public_key"),
    credentialId: text("credential_id"),
    addedAt: timestamp("added_at", { withTimezone: true }).defaultNow().notNull(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("sellers_household_idx").on(t.householdId)],
);

export const paymentIntents = pgTable(
  "payment_intents",
  {
    /** Dedupe key: unique by construction, claimed exactly once. */
    idempotencyKey: text("idempotency_key").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id),
    spenderId: text("spender_id").notNull(),
    sellerId: text("seller_id").notNull(),
    amountKobo: bigint("amount_kobo", { mode: "number" }).notNull(),
    note: text("note"),
    status: text("status").$type<PaymentIntentStatus>().notNull().default("created"),
    /** Null until actually submitted; simulated refusals keep it null. */
    txHash: text("tx_hash"),
    refusalReason: text("refusal_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("payment_intents_household_idx").on(t.householdId),
    index("payment_intents_spender_idx").on(t.spenderId),
  ],
);

/** Archive kinds (src/lib/proof/archive.ts); simulated rows have no hash. */
export type ArchiveProofKind =
  | "payment"
  | "recorded_refusal"
  | "simulated_refusal"
  | "seller_exit";

export const proofRows = pgTable(
  "proof_rows",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id").references(() => households.id),
    kind: text("kind").$type<ArchiveProofKind>().notNull(),
    network: text("network").$type<"testnet" | "mainnet">().notNull().default("mainnet"),
    simulated: boolean("simulated").notNull().default(false),
    /** Required for submitted kinds, null for simulated (enforced in core + check in migration). */
    txHash: text("tx_hash"),
    ledger: bigint("ledger", { mode: "number" }),
    smartAccount: text("smart_account"),
    seller: text("seller"),
    token: text("token"),
    amountStroops: text("amount_stroops"),
    amountKobo: bigint("amount_kobo", { mode: "number" }),
    refusalCode: integer("refusal_code"),
    sellerName: text("seller_name").notNull().default(""),
    fundingSource: text("funding_source").$type<"own" | "seeded">(),
    seededAmountStroops: text("seeded_amount_stroops"),
    pairLabel: text("pair_label"),
    repeatOfTxHash: text("repeat_of_tx_hash"),
    exitGrossKobo: bigint("exit_gross_kobo", { mode: "number" }),
    exitFeeKobo: bigint("exit_fee_kobo", { mode: "number" }),
    exitNetKobo: bigint("exit_net_kobo", { mode: "number" }),
    exitApp: text("exit_app"),
    consentTier: text("consent_tier")
      .$type<ConsentTier>()
      .notNull()
      .default("public_anonymous"),
    attestation: text("attestation"),
    createdAt: createdAt(),
  },
  (t) => [
    index("proof_rows_household_idx").on(t.householdId),
    index("proof_rows_tx_hash_idx").on(t.txHash),
    index("proof_rows_created_idx").on(t.createdAt),
    // One archived row per submitted transaction + kind; simulated rows
    // (tx_hash null) are exempt in Postgres unique semantics.
    uniqueIndex("proof_rows_tx_kind_unique").on(t.txHash, t.kind),
    // Simulated rows never carry a hash; recorded rows always do.
    check(
      "proof_rows_simulated_hash_check",
      sql`(${t.simulated} = true AND ${t.txHash} IS NULL) OR (${t.simulated} = false AND ${t.txHash} IS NOT NULL)`,
    ),
    check("proof_rows_network_check", sql`${t.network} IN ('testnet', 'mainnet')`),
  ],
);

/**
 * Relayer idempotency: claimed exactly once by key; the same signed
 * envelope under a different key is a duplicate, never a second send.
 * Only hashes/fingerprints are stored — never the signed envelope.
 */
export const idempotencyRecords = pgTable(
  "idempotency_records",
  {
    key: text("key").primaryKey(),
    fingerprint: text("fingerprint").notNull(),
    envelopeHash: text("envelope_hash").notNull(),
    state: text("state")
      .$type<"in_flight" | "submitted" | "failed_on_chain" | "rejected" | "unknown">()
      .notNull()
      .default("in_flight"),
    result: jsonb("result"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("idempotency_envelope_unique").on(t.envelopeHash),
    index("idempotency_state_idx").on(t.state),
  ],
);

/** Operational alert events (no PII; codes + public hash only). */
export const alertEvents = pgTable(
  "alert_events",
  {
    id: text("id").primaryKey(),
    network: text("network").$type<"testnet" | "mainnet">().notNull().default("mainnet"),
    type: text("type").notNull(),
    severity: text("severity").$type<"info" | "warn" | "critical">().notNull(),
    code: text("code").notNull(),
    txHash: text("tx_hash"),
    refusalCode: integer("refusal_code"),
    message: text("message"),
    webhookAttempted: boolean("webhook_attempted").notNull().default(false),
    webhookOk: boolean("webhook_ok"),
    webhookStatus: integer("webhook_status"),
    createdAt: createdAt(),
  },
  (t) => [
    index("alert_events_created_idx").on(t.createdAt),
    index("alert_events_type_idx").on(t.type),
  ],
);

export const alerts = pgTable(
  "alerts",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id),
    eventId: text("event_id").notNull(),
    type: text("type").notNull(),
    severity: text("severity").$type<"info" | "attention" | "urgent">().notNull(),
    audience: text("audience")
      .$type<"payer" | "spender" | "seller" | "household">()
      .notNull(),
    actorId: text("actor_id"),
    subjectId: text("subject_id"),
    amountKobo: bigint("amount_kobo", { mode: "number" }),
    message: text("message").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("alerts_household_idx").on(t.householdId),
    index("alerts_household_created_idx").on(t.householdId, t.createdAt),
  ],
);

/** Single-use invite tokens; only SHA-256 hashes are stored. */
export const invites = pgTable(
  "invites",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id),
    role: text("role").$type<"spender" | "seller">().notNull(),
    memberId: text("member_id"),
    sellerId: text("seller_id"),
    tokenHash: text("token_hash").notNull(),
    status: text("status")
      .$type<"pending" | "accepted" | "revoked" | "expired">()
      .notNull()
      .default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("invites_token_hash_unique").on(t.tokenHash),
    index("invites_household_idx").on(t.householdId),
  ],
);

/** Browser sessions; cookie carries the raw token, DB stores its hash. */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id),
    actorId: text("actor_id").notNull(),
    role: text("role").$type<"payer" | "spender" | "seller">().notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("sessions_token_hash_unique").on(t.tokenHash),
    index("sessions_household_idx").on(t.householdId),
  ],
);
