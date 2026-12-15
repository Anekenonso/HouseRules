import { describe, expect, it } from "vitest";
import {
  alertForEvent,
  alertsForEvents,
  buildEvent,
  claimBalanceKobo,
  createClaimLedger,
  creditClaim,
  eventsForAudience,
  exitClaim,
  markAlertRead,
  sortEvents,
  validateClaimLedger,
} from "@/lib/core";

const T0 = "2026-12-15T10:00:00.000Z";
const T1 = "2026-12-15T11:00:00.000Z";
const HASH = "e".repeat(64);
const HASH2 = "f".repeat(64);

describe("records and alerts", () => {
  it("builder fills severity/audience from policy and derives a stable id", () => {
    const input = {
      householdId: "hh_1",
      type: "payment_refused" as const,
      actorId: "spender_chidi",
      subjectId: "seller_adaeze",
      amountKobo: 245_000,
      message: "Payment refused: over the cap the payer set.",
      createdAt: T0,
    };
    const a = buildEvent(input);
    const b = buildEvent(input);
    expect(a.id).toBe(b.id);
    expect(a).toMatchObject({ severity: "attention", audience: "payer" });
    const alert = alertForEvent(a);
    expect(alert).toMatchObject({ eventId: a.id, audience: "payer", readAt: null });
    expect(markAlertRead(alert!, T1).readAt).toBe(T1);
    expect(markAlertRead(markAlertRead(alert!, T1), T0).readAt).toBe(T1); // first read wins
  });

  it("record-only types produce no alert; revocations are urgent", () => {
    const created = buildEvent({
      householdId: "hh_1",
      type: "household_created",
      message: "Household created.",
      createdAt: T0,
    });
    expect(alertForEvent(created)).toBeNull();
    const revoked = buildEvent({
      householdId: "hh_1",
      type: "spender_revoked",
      message: "Chidi can no longer spend.",
      createdAt: T0,
    });
    expect(revoked.severity).toBe("urgent");
    expect(alertsForEvents([created, revoked])).toHaveLength(1);
  });

  it("rejects empty messages and non-integer amounts", () => {
    expect(() =>
      buildEvent({ householdId: "hh_1", type: "household_funded", message: " ", createdAt: T0 }),
    ).toThrow();
    expect(() =>
      buildEvent({
        householdId: "hh_1",
        type: "household_funded",
        message: "Funded.",
        amountKobo: 10.5,
        createdAt: T0,
      }),
    ).toThrow();
  });

  it("audience filtering includes household-wide records; sorting is chronological", () => {
    const payerAlert = buildEvent({
      householdId: "hh_1",
      type: "payment_confirmed",
      message: "Payment confirmed.",
      createdAt: T1,
    });
    const householdWide = buildEvent({
      householdId: "hh_1",
      type: "household_paused",
      message: "Spending paused.",
      createdAt: T0,
    });
    const sellerAlert = buildEvent({
      householdId: "hh_1",
      type: "seller_claim_credited",
      message: "Money added to your claim balance.",
      createdAt: T1,
    });
    const all = [payerAlert, householdWide, sellerAlert];
    expect(eventsForAudience(all, "payer").map((e) => e.type)).toEqual([
      "household_paused",
      "payment_confirmed",
    ]);
    expect(eventsForAudience(all, "seller").map((e) => e.type)).toEqual([
      "household_paused",
      "seller_claim_credited",
    ]);
    expect(sortEvents(all)[0].type).toBe("household_paused");
  });
});

describe("seller claim ledger", () => {
  it("credits only from confirmed payments (hash required), idempotently", () => {
    let ledger = createClaimLedger({ sellerId: "seller_adaeze", now: T0 });
    expect(claimBalanceKobo(ledger)).toBe(0);
    expect(() =>
      creditClaim(ledger, { entryId: "c1", amountKobo: 100_000, txHash: "nope", now: T0 }),
    ).toThrow();
    const first = creditClaim(ledger, {
      entryId: "c1",
      amountKobo: 1_000_000,
      txHash: HASH,
      now: T0,
    });
    ledger = first.ledger;
    expect(first.duplicate).toBe(false);
    expect(claimBalanceKobo(ledger)).toBe(1_000_000);
    const replay = creditClaim(ledger, {
      entryId: "c1",
      amountKobo: 1_000_000,
      txHash: HASH,
      now: T1,
    });
    expect(replay.duplicate).toBe(true);
    expect(claimBalanceKobo(replay.ledger)).toBe(1_000_000);
    expect(() =>
      creditClaim(ledger, { entryId: "c1", amountKobo: 5, txHash: HASH, now: T1 }),
    ).toThrowError(expect.objectContaining({ code: "invalid_ledger_entry" }));
  });

  it("exit: seller bears her fee, exact net, HouseRules fee always zero", () => {
    let ledger = createClaimLedger({ sellerId: "seller_adaeze", now: T0 });
    ledger = creditClaim(ledger, {
      entryId: "c1",
      amountKobo: 1_000_000,
      txHash: HASH,
      now: T0,
    }).ledger;
    const exit = exitClaim(ledger, {
      entryId: "x1",
      grossKobo: 1_000_000,
      feeKobo: 20_000,
      txHash: HASH2,
      now: T1,
    });
    expect(exit.entry).toMatchObject({
      kind: "exit",
      amountKobo: 1_000_000,
      feeKobo: 20_000,
      netKobo: 980_000, // ₦10,000 - ₦200 = ₦9,800 exact
      houseRulesFeeKobo: 0,
    });
    expect(claimBalanceKobo(exit.ledger)).toBe(0);
    expect(exit.ledger.totalExitFeesKobo).toBe(20_000);
    expect(exit.ledger.totalExitedNetKobo).toBe(980_000);
    expect(validateClaimLedger(exit.ledger)).toEqual({ ok: true, errors: [] });
  });

  it("partial exits accumulate; over-balance and fee>=gross refuse", () => {
    let ledger = createClaimLedger({ sellerId: "seller_adaeze", now: T0 });
    ledger = creditClaim(ledger, {
      entryId: "c1",
      amountKobo: 500_000,
      txHash: HASH,
      now: T0,
    }).ledger;
    ledger = exitClaim(ledger, { entryId: "x1", grossKobo: 200_000, feeKobo: 0, now: T1 }).ledger;
    expect(claimBalanceKobo(ledger)).toBe(300_000);
    expect(ledger.entries[1].txHash).toBeNull(); // partner leg pending, labelled as such
    expect(() =>
      exitClaim(ledger, { entryId: "x2", grossKobo: 300_001, feeKobo: 0, now: T1 }),
    ).toThrowError(expect.objectContaining({ code: "insufficient_claim_balance" }));
    expect(() =>
      exitClaim(ledger, { entryId: "x3", grossKobo: 100_000, feeKobo: 100_000, now: T1 }),
    ).toThrowError(expect.objectContaining({ code: "invalid_ledger_entry" }));
    const replay = exitClaim(ledger, { entryId: "x1", grossKobo: 200_000, feeKobo: 0, now: T1 });
    expect(replay.duplicate).toBe(true);
    expect(claimBalanceKobo(replay.ledger)).toBe(300_000);
  });

  it("validateClaimLedger catches tampered totals and fee creep", () => {
    let ledger = createClaimLedger({ sellerId: "seller_adaeze", now: T0 });
    ledger = creditClaim(ledger, {
      entryId: "c1",
      amountKobo: 500_000,
      txHash: HASH,
      now: T0,
    }).ledger;
    expect(validateClaimLedger({ ...ledger, balanceKobo: 999 }).ok).toBe(false);
    const feeCreep = {
      ...ledger,
      entries: ledger.entries.map((e) => ({ ...e, houseRulesFeeKobo: 500 as never })),
    };
    expect(validateClaimLedger(feeCreep).errors.join(" ")).toMatch(/HouseRules fee/);
  });
});
