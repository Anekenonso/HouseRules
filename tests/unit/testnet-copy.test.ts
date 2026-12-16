import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ui = readFileSync("src/components/testnet-flow.tsx", "utf8").replace(/\s+/g, " ");
const doc = readFileSync("docs/TESTNET-REAL-FLOW.md", "utf8");

describe("real testnet copy guard", () => {
  it("labels test value and proof limits", () => {
    expect(ui).toContain("Real Stellar testnet transactions with test USDC");
    expect(ui).toContain("no naira bank/OPay credit is claimed");
    expect(ui).toContain("Simulated refusals elsewhere remain hashless");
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
