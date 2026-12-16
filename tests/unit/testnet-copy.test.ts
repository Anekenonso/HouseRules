import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ui = readFileSync("src/components/testnet-flow.tsx", "utf8").replace(/\s+/g, " ");
const doc = readFileSync("docs/TESTNET-REAL-FLOW.md", "utf8");

describe("real testnet copy guard", () => {
  it("labels test value and proof limits", () => {
    expect(ui).toContain("Test preview only: test dollars");
    expect(ui).toContain("no naira bank/OPay credit is claimed");
    expect(ui).toContain("Example refusals elsewhere have no public receipt");
    expect(doc).toContain("No mainnet and no tester money");
    expect(doc).toContain("WebAuthn verifier payment/admin signing");
    expect(doc).toContain("UNVERIFIED");
  });

  it("does not claim bank payout or percentage revenue", () => {
    expect(ui).not.toMatch(/naira (landed|received|credited) in (a )?(bank|OPay)/i);
    expect(ui).not.toMatch(/1%|percentage fee charged/i);
    expect(doc).toContain("no percentage/per-payment fee");
  });
});


describe("handover cleanup", () => {
  it("never renders invite tokens or redundant role banners", () => {
    expect(ui).not.toContain("inviteLink");
    expect(ui).not.toContain("Saved pending invites on this phone");
    expect(ui).not.toContain("Now acting as ${target.name}");
    expect(ui).toContain("Links stay hidden");
    expect(ui).toContain("writeSavedInvites(next.actor.householdId, restored)");
  });
  it("hides controlled destination balance and full receiving address", () => {
    expect(ui).not.toContain("controlled test account (not an approved seller) balance");
    expect(ui).toContain('probe === "unapproved" || sellerClaimBalance === null ? null');
    expect(ui).toContain('Receiving address: {short(actorRow');
  });
});
