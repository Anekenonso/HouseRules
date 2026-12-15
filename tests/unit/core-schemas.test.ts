import { describe, expect, it } from "vitest";
import {
  createPaymentIntent,
  defaultAttestation,
} from "@/lib/core";
import {
  addSellerInputSchema,
  createHouseholdInputSchema,
  createPaymentIntentInputSchema,
  exitClaimInputSchema,
  paymentIntentSchema,
  proofRowSchema,
  setRulesInputSchema,
} from "@/lib/core/schemas";

const T0 = "2026-12-15T10:00:00.000Z";
const HASH = "a".repeat(64);

describe("core zod boundary schemas", () => {
  it("accepts a well-formed payment intent and rejects a forged key", () => {
    const intent = createPaymentIntent({
      householdId: "hh_1",
      spenderId: "spender_chidi",
      sellerId: "seller_adaeze",
      amountKobo: 245_000,
      clientNonce: "tap-0001-abcd",
      note: "school fabric",
    });
    expect(paymentIntentSchema.parse(intent)).toEqual(intent);
    expect(
      paymentIntentSchema.safeParse({ ...intent, idempotencyKey: "hrpay_forged" }).success,
    ).toBe(false);
    expect(paymentIntentSchema.safeParse({ ...intent, amountKobo: 10.5 }).success).toBe(false);
    expect(paymentIntentSchema.safeParse({ ...intent, amountKobo: -1 }).success).toBe(false);
  });

  it("create-intent input requires a retry-stable nonce", () => {
    const input = {
      householdId: "hh_1",
      spenderId: "spender_chidi",
      sellerId: "seller_adaeze",
      amountKobo: 245_000,
      clientNonce: "tap-0001-abcd",
    };
    expect(createPaymentIntentInputSchema.safeParse(input).success).toBe(true);
    expect(
      createPaymentIntentInputSchema.safeParse({ ...input, clientNonce: "short" }).success,
    ).toBe(false);
  });

  it("proof row schema enforces hash honesty at the boundary", () => {
    const row = {
      id: "proof_1",
      kind: "payment_confirmed",
      txHash: HASH,
      amountKobo: 245_000,
      sellerName: "Adaeze Fabrics",
      consentTier: "public_named",
      attestation: defaultAttestation("payment_confirmed"),
      createdAt: T0,
    };
    expect(proofRowSchema.safeParse(row).success).toBe(true);
    expect(proofRowSchema.safeParse({ ...row, txHash: null }).success).toBe(false);
    expect(
      proofRowSchema.safeParse({
        ...row,
        kind: "payment_refused_simulated",
        attestation: defaultAttestation("payment_refused_simulated"),
      }).success,
    ).toBe(false); // simulated with a hash
    expect(
      proofRowSchema.safeParse({
        ...row,
        kind: "payment_refused_simulated",
        txHash: null,
        attestation: defaultAttestation("payment_refused_simulated"),
      }).success,
    ).toBe(true);
    expect(
      proofRowSchema.safeParse({ ...row, attestation: "Naira landed in her bank." }).success,
    ).toBe(false);
  });

  it("household/rules/seller inputs validate shape and PII guard", () => {
    expect(
      createHouseholdInputSchema.safeParse({
        id: "hh_1",
        payerId: "payer_ada",
        payerFirstName: "Ada",
        planTier: "family",
        now: T0,
      }).success,
    ).toBe(true);
    expect(
      createHouseholdInputSchema.safeParse({
        id: "hh_1",
        payerId: "payer_ada",
        payerFirstName: "Ada 08031234567",
        planTier: "family",
        now: T0,
      }).success,
    ).toBe(false);
    expect(
      setRulesInputSchema.safeParse({
        actorId: "payer_ada",
        capKobo: 1_500_000,
        windowHours: 24,
        expiresAt: "2026-12-22T10:00:00.000Z",
        now: T0,
      }).success,
    ).toBe(true);
    expect(
      addSellerInputSchema.safeParse({
        actorId: "payer_ada",
        sellerId: "seller_adaeze",
        displayName: "Adaeze Fabrics",
        kind: "digital",
        now: T0,
      }).success,
    ).toBe(true);
    expect(
      exitClaimInputSchema.safeParse({
        entryId: "x1",
        grossKobo: 100_000,
        feeKobo: 100_000,
        now: T0,
      }).success,
    ).toBe(false);
  });
});
