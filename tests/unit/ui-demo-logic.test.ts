import { describe, expect, it } from "vitest";
import { ARCHIVED_PROOF, explorerTxUrl } from "@/lib/demo-data";
import {
  demoExitQuote,
  demoReducer,
  evaluatePayment,
  fundQuoteUsdCents,
  initialDemoState,
  remainingKobo,
  sweepableKobo,
  type DemoState,
} from "@/components/demo-logic";

const at = "10:00";

function pay(state: DemoState, sellerId: string, amountKobo: number): DemoState {
  return demoReducer(state, { type: "pay", sellerId, amountKobo, at });
}

describe("ui demo logic: seeded family", () => {
  it("remaining is cap minus spent (₦15,000 − ₦6,200 = ₦8,800)", () => {
    expect(remainingKobo(initialDemoState())).toBe(880_000);
  });
  it("fund quote uses the labelled demo rate (₦45,000 ≈ $30)", () => {
    expect(fundQuoteUsdCents(4_500_000)).toBe(3_000);
    expect(fundQuoteUsdCents(0)).toBe(0);
  });
  it("exact-net exit: ₦10,000 − ₦200 seller fee = ₦9,800, no percentage", () => {
    expect(demoExitQuote(1_000_000)).toEqual({ grossKobo: 1_000_000, feeKobo: 20_000, netKobo: 980_000 });
    expect(demoExitQuote(20_000)).toBeNull();
  });
});

describe("ui demo logic: payment verdicts", () => {
  it("approves an approved seller under the cap and updates every surface", () => {
    const next = pay(initialDemoState(), "adaeze", 245_000);
    expect(next.spentKobo).toBe(620_000 + 245_000);
    expect(next.balanceKobo).toBe(4_500_000 - 245_000);
    expect(next.sellerClaimKobo).toBe(1_000_000 + 245_000);
    expect(next.sellerPayments[0].amountKobo).toBe(245_000);
    expect(next.records[0]).toMatchObject({ status: "approved", hash: null });
  });
  it("biller payment does not grow the seller balance", () => {
    const next = pay(initialDemoState(), "quickdata", 100_000);
    expect(next.sellerClaimKobo).toBe(1_000_000);
    expect(next.records[0].detail).toContain("not live yet");
  });
  it("refuses unapproved, over-cap, zero and paused — hashless, balances unchanged", () => {
    const base = initialDemoState();
    for (const [state, seller, amount, code] of [
      [base, "unknown", 100_000, "recipient_not_allowed"],
      [base, "adaeze", 880_001, "spending_limit_exceeded"],
      [base, "adaeze", 0, "invalid_amount"],
      [demoReducer(base, { type: "pause", at }), "adaeze", 100_000, "paused"],
      [demoReducer(base, { type: "revoke", at }), "adaeze", 100_000, "revoked"],
    ] as const) {
      const verdict = evaluatePayment(state, seller, amount);
      expect(verdict.ok).toBe(false);
      if (!verdict.ok) expect(verdict.code).toBe(code);
      const next = pay(state, seller, amount);
      expect(next.balanceKobo).toBe(state.balanceKobo);
      expect(next.spentKobo).toBe(state.spentKobo);
      expect(next.records[0]).toMatchObject({ status: "refused", hash: null });
    }
  });
});

describe("ui demo logic: seller lifecycle", () => {
  it("added seller cools, then first payment is capped at ₦1,000, then uncapped", () => {
    let s = demoReducer(initialDemoState(), { type: "add-seller", name: "Mama Nkechi", detail: "", at });
    const id = s.sellers[s.sellers.length - 1].id;
    expect(evaluatePayment(s, id, 50_000)).toMatchObject({ ok: false, code: "seller_cooling" });
    s = demoReducer(s, { type: "complete-cooling", sellerId: id, at });
    expect(evaluatePayment(s, id, 100_001)).toMatchObject({ ok: false, code: "first_payment_cap" });
    s = pay(s, id, 100_000);
    expect(s.records[0].status).toBe("approved");
    expect(evaluatePayment(s, id, 200_000).ok).toBe(true);
  });
  it("spender request waits for payer approval before cooling", () => {
    let s = demoReducer(initialDemoState(), { type: "request-seller", name: "Bookshop", detail: "books", at });
    const id = s.sellers[s.sellers.length - 1].id;
    expect(evaluatePayment(s, id, 10_000)).toMatchObject({ ok: false, code: "recipient_not_allowed" });
    s = demoReducer(s, { type: "approve-request", sellerId: id, at });
    expect(s.sellers.find((x) => x.id === id)?.status).toBe("cooling");
  });
});

describe("ui demo logic: payer controls", () => {
  it("pause keeps cap history; revoke + reinstate resets it", () => {
    let s = demoReducer(initialDemoState(), { type: "pause", at });
    s = demoReducer(s, { type: "resume", at });
    expect(s.spentKobo).toBe(620_000);
    s = demoReducer(s, { type: "revoke", at });
    s = demoReducer(s, { type: "reinstate", at });
    expect(s.spenderStatus).toBe("active");
    expect(s.spentKobo).toBe(0);
  });
  it("sweep returns everything above what could still be spent; all of it after revoke", () => {
    const base = initialDemoState();
    expect(sweepableKobo(base)).toBe(4_500_000 - 880_000);
    const swept = demoReducer(base, { type: "sweep", at });
    expect(swept.balanceKobo).toBe(880_000);
    const revoked = demoReducer(base, { type: "revoke", at });
    expect(sweepableKobo(revoked)).toBe(4_500_000);
  });
  it("fund and cap changes are recorded hashless", () => {
    let s = demoReducer(initialDemoState(), { type: "fund", amountKobo: 3_000_000, at });
    expect(s.balanceKobo).toBe(7_500_000);
    s = demoReducer(s, { type: "set-cap", capKobo: 2_000_000, windowLabel: "rolling 24 hours", at });
    expect(remainingKobo(s)).toBe(2_000_000 - 620_000);
    expect(s.records.every((r) => r.hash === null)).toBe(true);
  });
  it("seller exit reduces the claim and never claims naira landed", () => {
    const s = demoReducer(initialDemoState(), { type: "exit-seller", amountKobo: 1_000_000, at });
    expect(s.sellerClaimKobo).toBe(0);
    expect(s.records[0].amountKobo).toBe(980_000);
    expect(s.records[0].detail).toContain("no naira landed");
    // Over-balance exit is a no-op.
    expect(demoReducer(s, { type: "exit-seller", amountKobo: 500_000, at })).toBe(s);
  });
});

describe("ui demo logic: archived proof rows", () => {
  it("carries the five spike hashes incl. pause/revoke with explorer links", () => {
    expect(ARCHIVED_PROOF.map((r) => r.hash)).toEqual([
      "58334b716192ff839556bfbb99f3f3900bd0f83e951903906f5dfb73586ab6e6",
      "56a50de5eee799e0f40e9c617f69f9b89a3069cd78b6d61df72d9bce942a88c6",
      "f1bb4a7088b18538480fad9169d113aa3d40c0a848c56d26e1816f70020c867e",
      "2b97cbbb360844b37f6242bdae47011df64550586a9e4c30f21e14036631226f",
      "c5ea9e6b9420b63493a3795d26786c8706e28ce3e708205427418d81f814df9b",
    ]);
    expect(explorerTxUrl(ARCHIVED_PROOF[0].hash)).toBe(
      "https://stellar.expert/explorer/testnet/tx/58334b716192ff839556bfbb99f3f3900bd0f83e951903906f5dfb73586ab6e6",
    );
  });
});
