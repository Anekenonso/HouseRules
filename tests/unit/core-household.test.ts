import { describe, expect, it } from "vitest";
import {
  CoreError,
  acceptSpenderInvite,
  addSeller,
  approvedSellersAt,
  createHousehold,
  evaluatePayment,
  fundHousehold,
  inviteSpender,
  pauseHousehold,
  pauseSpender,
  recordSpend,
  reinstateSpender,
  remainingCapKobo,
  removeSeller,
  resumeHousehold,
  revokeSpender,
  rollingSpentKobo,
  sellerStatusAt,
  setRules,
  subscriptionKobo,
  sweepHousehold,
  type Household,
} from "@/lib/core";

const T0 = "2026-12-15T10:00:00.000Z";
const T1 = "2026-12-15T11:00:00.000Z";
const DAY = "2026-12-16T10:00:01.000Z"; // just past 24h cooling
const WEEK = "2026-12-22T10:00:00.000Z";

function baseHousehold(): Household {
  return createHousehold({
    id: "hh_1",
    payerId: "payer_ada",
    payerFirstName: "Ada",
    planTier: "family",
    now: T0,
  }).household;
}

/** Funded ₦45,000, spender Chidi active, cap ₦15,000/24h, seller cooling. */
function readyHousehold(): Household {
  let h = baseHousehold();
  h = fundHousehold(h, { actorId: "payer_ada", amountKobo: 4_500_000, now: T0 }).household;
  h = inviteSpender(h, {
    actorId: "payer_ada",
    spenderId: "spender_chidi",
    firstName: "Chidi",
    now: T0,
  }).household;
  h = acceptSpenderInvite(h, { spenderId: "spender_chidi", now: T0 }).household;
  h = setRules(h, {
    actorId: "payer_ada",
    capKobo: 1_500_000,
    windowHours: 24,
    expiresAt: WEEK,
    now: T0,
  }).household;
  h = addSeller(h, {
    actorId: "payer_ada",
    sellerId: "seller_adaeze",
    displayName: "Adaeze Fabrics",
    kind: "digital",
    now: T0,
  }).household;
  return h;
}

const pay = (over: Partial<Parameters<typeof evaluatePayment>[1]> = {}) => ({
  spenderId: "spender_chidi",
  sellerId: "seller_adaeze",
  amountKobo: 50_000,
  now: T1,
  ...over,
});

describe("subscription anchors (payer-paid, no percentage)", () => {
  it("family ₦1,500 and business ₦5,000 in kobo", () => {
    expect(subscriptionKobo("family")).toBe(150_000);
    expect(subscriptionKobo("business")).toBe(500_000);
  });
});

describe("household creation and funding", () => {
  it("payer is sole owner and active; balance starts at zero", () => {
    const { household, events } = createHousehold({
      id: "hh_1",
      payerId: "payer_ada",
      payerFirstName: "Ada",
      planTier: "family",
      now: T0,
    });
    expect(household.payerId).toBe("payer_ada");
    expect(household.balanceKobo).toBe(0);
    expect(household.members).toHaveLength(1);
    expect(household.members[0]).toMatchObject({ role: "payer", status: "active" });
    expect(events[0].type).toBe("household_created");
  });

  it("only the payer can fund; funding is integer kobo and immutable", () => {
    const h = readyHousehold();
    expect(() =>
      fundHousehold(h, { actorId: "spender_chidi", amountKobo: 100, now: T1 }),
    ).toThrowError(expect.objectContaining({ code: "not_payer" }));
    expect(() => fundHousehold(h, { actorId: "payer_ada", amountKobo: 10.5, now: T1 })).toThrow(
      CoreError,
    );
    expect(() => fundHousehold(h, { actorId: "payer_ada", amountKobo: 0, now: T1 })).toThrow(
      CoreError,
    );
    const before = h.balanceKobo;
    const { household, events } = fundHousehold(h, {
      actorId: "payer_ada",
      amountKobo: 100_000,
      now: T1,
    });
    expect(household.balanceKobo).toBe(before + 100_000);
    expect(h.balanceKobo).toBe(before); // input untouched
    expect(events[0]).toMatchObject({ type: "household_funded", amountKobo: 100_000 });
  });

  it("rejects phone-number-like first names (PII guard)", () => {
    expect(() =>
      createHousehold({
        id: "hh_x",
        payerId: "p1",
        payerFirstName: "Ada 08031234567",
        planTier: "family",
        now: T0,
      }),
    ).toThrow(CoreError);
  });
});

describe("spender invite lifecycle", () => {
  it("invited spender cannot spend until they accept", () => {
    let h = baseHousehold();
    h = fundHousehold(h, { actorId: "payer_ada", amountKobo: 1_000_000, now: T0 }).household;
    h = inviteSpender(h, {
      actorId: "payer_ada",
      spenderId: "spender_chidi",
      firstName: "Chidi",
      now: T0,
    }).household;
    h = setRules(h, {
      actorId: "payer_ada",
      capKobo: 500_000,
      windowHours: 24,
      expiresAt: WEEK,
      now: T0,
    }).household;
    h = addSeller(h, {
      actorId: "payer_ada",
      sellerId: "s1",
      displayName: "QuickData",
      kind: "biller",
      now: T0,
      coolingHours: 0,
    }).household;
    expect(evaluatePayment(h, pay({ sellerId: "s1" }))).toMatchObject({
      ok: false,
      reason: "revoked_or_paused",
    });
    h = acceptSpenderInvite(h, { spenderId: "spender_chidi", now: T1 }).household;
    expect(evaluatePayment(h, pay({ sellerId: "s1" })).ok).toBe(true);
    expect(() => acceptSpenderInvite(h, { spenderId: "spender_chidi", now: T1 })).toThrow(
      CoreError,
    );
  });

  it("family plan includes one spender; business includes three", () => {
    let h = readyHousehold();
    expect(() =>
      inviteSpender(h, {
        actorId: "payer_ada",
        spenderId: "spender_two",
        firstName: "Funmi",
        now: T1,
      }),
    ).toThrowError(expect.objectContaining({ code: "spender_limit_reached" }));
    // Revoking frees the slot.
    h = revokeSpender(h, { actorId: "payer_ada", spenderId: "spender_chidi", now: T1 }).household;
    h = inviteSpender(h, {
      actorId: "payer_ada",
      spenderId: "spender_two",
      firstName: "Funmi",
      now: T1,
    }).household;
    expect(h.members.find((m) => m.id === "spender_two")?.status).toBe("invited");
  });

  it("spender cannot invite, set rules, or add sellers (delegate, not owner)", () => {
    const h = readyHousehold();
    const asSpender = { actorId: "spender_chidi", now: T1 };
    expect(() =>
      inviteSpender(h, { ...asSpender, spenderId: "x", firstName: "X" }),
    ).toThrowError(expect.objectContaining({ code: "not_payer" }));
    expect(() =>
      setRules(h, { ...asSpender, capKobo: 1, windowHours: 1, expiresAt: WEEK }),
    ).toThrowError(expect.objectContaining({ code: "not_payer" }));
    expect(() =>
      addSeller(h, { ...asSpender, sellerId: "s2", displayName: "S2", kind: "digital" }),
    ).toThrowError(expect.objectContaining({ code: "not_payer" }));
  });

  it("duplicate member id is refused", () => {
    const h = readyHousehold();
    expect(() =>
      inviteSpender(h, {
        actorId: "payer_ada",
        spenderId: "spender_chidi",
        firstName: "Chidi",
        now: T1,
      }),
    ).toThrowError(expect.objectContaining({ code: "member_exists" }));
  });
});

describe("rules: rolling cap and expiry", () => {
  it("rules expiry must be in the future and window bounded", () => {
    const h = baseHousehold();
    expect(() =>
      setRules(h, { actorId: "payer_ada", capKobo: 100, windowHours: 24, expiresAt: T0, now: T0 }),
    ).toThrowError(expect.objectContaining({ code: "rules_expired" }));
    expect(() =>
      setRules(h, { actorId: "payer_ada", capKobo: 100, windowHours: 0, expiresAt: WEEK, now: T0 }),
    ).toThrow(CoreError);
  });

  it("no rules means no spending; expired rules refuse as expired", () => {
    let h = baseHousehold();
    h = fundHousehold(h, { actorId: "payer_ada", amountKobo: 1_000_000, now: T0 }).household;
    h = inviteSpender(h, {
      actorId: "payer_ada",
      spenderId: "spender_chidi",
      firstName: "Chidi",
      now: T0,
    }).household;
    h = acceptSpenderInvite(h, { spenderId: "spender_chidi", now: T0 }).household;
    expect(evaluatePayment(h, pay())).toMatchObject({ ok: false, reason: "rules_not_set" });
    const ready = readyHousehold();
    expect(evaluatePayment(ready, pay({ now: WEEK }))).toMatchObject({
      ok: false,
      reason: "expired",
    });
  });

  it("rolling cap: spends accumulate, then fall out of the window", () => {
    let h = readyHousehold(); // cap ₦15,000 / 24h, seller cooling cap ₦1,000
    const afterCooling = DAY;
    const result = recordSpend(h, {
      intentId: "intent_1",
      spenderId: "spender_chidi",
      sellerId: "seller_adaeze",
      amountKobo: 1_000_000,
      now: afterCooling,
    });
    h = result.household;
    expect(h.balanceKobo).toBe(3_500_000);
    expect(rollingSpentKobo(h, afterCooling)).toBe(1_000_000);
    expect(remainingCapKobo(h, afterCooling)).toBe(500_000);
    expect(
      evaluatePayment(h, pay({ amountKobo: 500_001, now: afterCooling })),
    ).toMatchObject({ ok: false, reason: "over_cap" });
    expect(evaluatePayment(h, pay({ amountKobo: 500_000, now: afterCooling })).ok).toBe(true);
    // 25h later the first spend has left the 24h window.
    const later = "2026-12-17T11:00:02.000Z";
    expect(rollingSpentKobo(h, later)).toBe(0);
    expect(remainingCapKobo(h, later)).toBe(1_500_000);
  });

  it("recordSpend is idempotent per intent and refuses out-of-rules spends", () => {
    const h = readyHousehold();
    const first = recordSpend(h, {
      intentId: "intent_1",
      spenderId: "spender_chidi",
      sellerId: "seller_adaeze",
      amountKobo: 50_000,
      now: T1,
    });
    const replay = recordSpend(first.household, {
      intentId: "intent_1",
      spenderId: "spender_chidi",
      sellerId: "seller_adaeze",
      amountKobo: 50_000,
      now: T1,
    });
    expect(replay.duplicate).toBe(true);
    expect(replay.household.balanceKobo).toBe(first.household.balanceKobo);
    expect(() =>
      recordSpend(h, {
        intentId: "intent_2",
        spenderId: "spender_chidi",
        sellerId: "seller_unknown",
        amountKobo: 50_000,
        now: T1,
      }),
    ).toThrowError(expect.objectContaining({ code: "unapproved_seller" }));
  });

  it("insufficient balance refuses even inside the cap", () => {
    let h = readyHousehold();
    h = { ...h, balanceKobo: 10_000 };
    expect(evaluatePayment(h, pay({ amountKobo: 50_000 }))).toMatchObject({
      ok: false,
      reason: "insufficient_balance",
    });
  });
});

describe("sellers and cooling", () => {
  it("cooling seller: small first payment only, full cap after cooling", () => {
    const h = readyHousehold();
    const seller = h.sellers[0];
    expect(sellerStatusAt(seller, T1)).toBe("cooling");
    expect(evaluatePayment(h, pay({ amountKobo: 100_000 })).ok).toBe(true); // ₦1,000
    expect(evaluatePayment(h, pay({ amountKobo: 100_001 }))).toMatchObject({
      ok: false,
      reason: "over_cap",
    });
    expect(sellerStatusAt(seller, DAY)).toBe("approved");
    expect(evaluatePayment(h, pay({ amountKobo: 1_000_000, now: DAY })).ok).toBe(true);
  });

  it("unapproved and removed sellers refuse; re-adding re-cools", () => {
    let h = readyHousehold();
    expect(evaluatePayment(h, pay({ sellerId: "seller_unknown" }))).toMatchObject({
      ok: false,
      reason: "unapproved_seller",
    });
    h = removeSeller(h, { actorId: "payer_ada", sellerId: "seller_adaeze", now: DAY }).household;
    expect(evaluatePayment(h, pay({ now: DAY }))).toMatchObject({
      ok: false,
      reason: "unapproved_seller",
    });
    expect(approvedSellersAt(h, DAY)).toHaveLength(0);
    h = addSeller(h, {
      actorId: "payer_ada",
      sellerId: "seller_adaeze",
      displayName: "Adaeze Fabrics",
      kind: "digital",
      now: DAY,
    }).household;
    expect(sellerStatusAt(h.sellers[0], DAY)).toBe("cooling");
    expect(() => removeSeller(h, { actorId: "spender_chidi", sellerId: "seller_adaeze", now: DAY }))
      .toThrowError(expect.objectContaining({ code: "not_payer" }));
  });

  it("duplicate live seller is refused", () => {
    const h = readyHousehold();
    expect(() =>
      addSeller(h, {
        actorId: "payer_ada",
        sellerId: "seller_adaeze",
        displayName: "Adaeze Again",
        kind: "digital",
        now: T1,
      }),
    ).toThrowError(expect.objectContaining({ code: "seller_exists" }));
  });
});

describe("pause / revoke / reinstate / sweep", () => {
  it("pause blocks spending, reinstate restores it, revoke is final", () => {
    let h = readyHousehold();
    h = pauseSpender(h, { actorId: "payer_ada", spenderId: "spender_chidi", now: T1 }).household;
    expect(evaluatePayment(h, pay())).toMatchObject({ ok: false, reason: "revoked_or_paused" });
    h = reinstateSpender(h, {
      actorId: "payer_ada",
      spenderId: "spender_chidi",
      now: T1,
    }).household;
    expect(evaluatePayment(h, pay()).ok).toBe(true);
    h = revokeSpender(h, { actorId: "payer_ada", spenderId: "spender_chidi", now: T1 }).household;
    expect(evaluatePayment(h, pay())).toMatchObject({ ok: false, reason: "revoked_or_paused" });
    expect(() =>
      reinstateSpender(h, { actorId: "payer_ada", spenderId: "spender_chidi", now: T1 }),
    ).toThrowError(expect.objectContaining({ code: "invalid_member_transition" }));
    expect(() =>
      pauseSpender(h, { actorId: "payer_ada", spenderId: "spender_chidi", now: T1 }),
    ).toThrow(CoreError);
  });

  it("the payer cannot be paused or revoked", () => {
    const h = readyHousehold();
    expect(() =>
      revokeSpender(h, { actorId: "payer_ada", spenderId: "payer_ada", now: T1 }),
    ).toThrow(CoreError);
  });

  it("household pause blocks all spending; resume restores", () => {
    let h = readyHousehold();
    h = pauseHousehold(h, { actorId: "payer_ada", now: T1 }).household;
    expect(evaluatePayment(h, pay())).toMatchObject({ ok: false, reason: "household_paused" });
    // Funding still works while paused.
    h = fundHousehold(h, { actorId: "payer_ada", amountKobo: 1_000, now: T1 }).household;
    h = resumeHousehold(h, { actorId: "payer_ada", now: T1 }).household;
    expect(evaluatePayment(h, pay()).ok).toBe(true);
  });

  it("sweep returns everything to the payer, revokes spenders, closes", () => {
    const h = readyHousehold();
    const { household, sweptKobo, events } = sweepHousehold(h, {
      actorId: "payer_ada",
      now: T1,
    });
    expect(sweptKobo).toBe(4_500_000);
    expect(household.balanceKobo).toBe(0);
    expect(household.totalSweptKobo).toBe(4_500_000);
    expect(household.status).toBe("closed");
    expect(household.members.find((m) => m.id === "spender_chidi")?.status).toBe("revoked");
    expect(events[0]).toMatchObject({ type: "household_swept", amountKobo: 4_500_000 });
    expect(evaluatePayment(household, pay())).toMatchObject({
      ok: false,
      reason: "household_closed",
    });
    expect(() =>
      fundHousehold(household, { actorId: "payer_ada", amountKobo: 1, now: T1 }),
    ).toThrowError(expect.objectContaining({ code: "household_closed" }));
    expect(() => sweepHousehold(h, { actorId: "spender_chidi", now: T1 })).toThrowError(
      expect.objectContaining({ code: "not_payer" }),
    );
  });
});
