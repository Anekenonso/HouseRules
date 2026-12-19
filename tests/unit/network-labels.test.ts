import { describe, expect, it } from "vitest";
import { labelsForNetwork } from "../../src/lib/network-labels";

describe("network labels gate", () => {
  it("only public flips to real-money wording", () => {
    const main = labelsForNetwork("public");
    expect(main.isMainnet).toBe(true);
    expect(main.badge).toContain("real money");
    expect(main.statusBody).not.toMatch(/test preview|no real money/i);
  });
  it("testnet, unset and unknown stay honestly test-preview", () => {
    for (const value of ["testnet", undefined, null, "", "mainnet", "PUBLIC"]) {
      const labels = labelsForNetwork(value);
      expect(labels.isMainnet).toBe(false);
      expect(labels.badge).toBe("Test preview · no real money");
      expect(labels.metadataSuffix).toContain("no real money");
    }
  });
  it("seller honesty and exit terms hold on both networks", () => {
    for (const value of ["public", "testnet"]) {
      const labels = labelsForNetwork(value);
      expect(labels.sellerMoneyHonesty).toContain("not naira in a bank or OPay account");
      expect(labels.sellerExit).toContain("seller bears the Blink exit fee");
      expect(labels.sellerExit).toContain("exact net");
      expect(labels.sellerExit).toContain("simple-KYC");
      expect(labels.demoBadge).toContain("no real money");
    }
  });
});
