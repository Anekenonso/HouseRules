/**
 * Zod schemas for core boundaries (API routes, form posts, DB rehydration).
 * Domain logic itself stays dependency-free; these mirror its validators so
 * untrusted input is rejected before it reaches the state machine.
 */

import { z } from "zod";
import { MAX_NOTE_LENGTH, isIdempotencyKey } from "./payment-intent";
import { PROOF_KINDS, validateProofRow, type ProofRow } from "./proof";
import { CONSENT_TIERS } from "./types";

const id = z.string().trim().min(1).max(128);
const isoTime = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "must be an ISO timestamp");
const kobo = z.number().int().safe();
const positiveKobo = kobo.positive();
const firstName = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((v) => !/\d{7,}/.test(v), "first name / role only — no phone or account numbers");

export const planTierSchema = z.enum(["family", "business"]);
export const consentTierSchema = z.enum(CONSENT_TIERS as unknown as [string, ...string[]]);

export const createHouseholdInputSchema = z.object({
  id,
  payerId: id,
  payerFirstName: firstName,
  planTier: planTierSchema,
  now: isoTime,
});

export const fundHouseholdInputSchema = z.object({
  actorId: id,
  amountKobo: positiveKobo,
  now: isoTime,
});

export const inviteSpenderInputSchema = z.object({
  actorId: id,
  spenderId: id,
  firstName,
  now: isoTime,
});

export const setRulesInputSchema = z.object({
  actorId: id,
  capKobo: positiveKobo,
  windowHours: z.number().int().min(1).max(24 * 31),
  expiresAt: isoTime,
  now: isoTime,
});

export const addSellerInputSchema = z.object({
  actorId: id,
  sellerId: id,
  displayName: z.string().trim().min(1).max(80),
  kind: z.enum(["digital", "biller", "informal"]),
  now: isoTime,
  coolingHours: z.number().int().min(0).max(24 * 14).optional(),
  firstPaymentCapKobo: positiveKobo.optional(),
});

export const spenderTransitionInputSchema = z.object({
  actorId: id,
  spenderId: id,
  now: isoTime,
});

/** Shared contract: PaymentIntent{idempotencyKey,householdId,spenderId,sellerId,amountKobo,note?} */
export const paymentIntentSchema = z.object({
  idempotencyKey: z.string().refine(isIdempotencyKey, "must be hrpay_ + 64 hex chars"),
  householdId: id,
  spenderId: id,
  sellerId: id,
  amountKobo: positiveKobo,
  note: z.string().trim().min(1).max(MAX_NOTE_LENGTH).optional(),
});

export const createPaymentIntentInputSchema = z.object({
  householdId: id,
  spenderId: id,
  sellerId: id,
  amountKobo: positiveKobo,
  note: z.string().trim().max(MAX_NOTE_LENGTH).optional(),
  clientNonce: z.string().min(8),
});

/** Shared contract: ProofRow{id,kind,txHash|null,amountKobo,sellerName,consentTier,attestation,createdAt} */
export const proofRowSchema = z
  .object({
    id,
    kind: z.enum(PROOF_KINDS as unknown as [string, ...string[]]),
    txHash: z
      .string()
      .regex(/^[0-9a-f]{64}$/, "must be a 64-char lowercase hex hash")
      .nullable(),
    amountKobo: kobo.nonnegative(),
    sellerName: z.string().max(80),
    consentTier: consentTierSchema,
    attestation: z.string().trim().min(1),
    createdAt: isoTime,
  })
  .superRefine((row, ctx) => {
    // Single source of truth for hash/honesty rules lives in proof.ts.
    const validation = validateProofRow(row as ProofRow);
    for (const error of validation.errors) {
      ctx.addIssue({ code: "custom", message: error });
    }
  });

export const householdEventSchema = z.object({
  id,
  householdId: id,
  type: z.string().min(1),
  actorId: id.nullable(),
  subjectId: z.string().nullable(),
  amountKobo: kobo.nullable(),
  message: z.string().trim().min(1).max(280),
  severity: z.enum(["info", "attention", "urgent"]),
  audience: z.enum(["payer", "spender", "seller", "household"]),
  createdAt: isoTime,
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});

export const creditClaimInputSchema = z.object({
  entryId: id,
  amountKobo: positiveKobo,
  txHash: z.string().regex(/^[0-9a-f]{64}$/),
  now: isoTime,
  note: z.string().max(140).optional(),
});

export const exitClaimInputSchema = z
  .object({
    entryId: id,
    grossKobo: positiveKobo,
    feeKobo: kobo.nonnegative(),
    txHash: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .nullable()
      .optional(),
    now: isoTime,
    note: z.string().max(140).optional(),
  })
  .refine((v) => v.feeKobo < v.grossKobo, {
    message: "exit fee must be below the gross amount",
    path: ["feeKobo"],
  });
