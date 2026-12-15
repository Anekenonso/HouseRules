import { bigint, boolean, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type {
  ConsentTier,
  HouseholdStatus,
  MemberRole,
  MemberStatus,
  PaymentIntentStatus,
  PlanTier,
  ProofKind,
  SellerKind,
  SellerStatus,
} from "../core";

/**
 * HouseRules persistence (testnet). Text ids, timestamptz everywhere, and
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
    /** Claim enrolment completed (seller holds her own key; no secret stored). */
    claimEnrolled: boolean("claim_enrolled").notNull().default(false),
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

export const proofRows = pgTable(
  "proof_rows",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id").references(() => households.id),
    kind: text("kind").$type<ProofKind>().notNull(),
    /** Required for submitted kinds, null for simulated (enforced in core). */
    txHash: text("tx_hash"),
    amountKobo: bigint("amount_kobo", { mode: "number" }).notNull(),
    sellerName: text("seller_name").notNull().default(""),
    consentTier: text("consent_tier").$type<ConsentTier>().notNull(),
    attestation: text("attestation").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("proof_rows_household_idx").on(t.householdId),
    index("proof_rows_tx_hash_idx").on(t.txHash),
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
