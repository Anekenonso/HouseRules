import { describe, expect, it } from "vitest";
import {
  dedupeSellers,
  hasUsdcTrustline,
  normalizeSellerName,
  plainChainError,
} from "@/lib/testnet/seller-readiness";
import { NETWORK } from "@/lib/testnet/constants";

describe("seller readiness", () => {
  it("keeps approved claim seller over duplicate cooling invite", () => {
    const sellers = dedupeSellers([
      { id: "a", displayName: "Mama Ebuka Store", status: "approved", claimAddress: "GD3C" },
      { id: "b", displayName: " mama  ebuka store ", status: "cooling", claimAddress: null },
    ]);
    expect(sellers).toHaveLength(1);
    expect(sellers[0].id).toBe("a");
  });

  it("detects only the pinned active-network USDC trustline", () => {
    expect(hasUsdcTrustline([{ asset_code: "USDC", asset_issuer: NETWORK.usdcIssuer }])).toBe(true);
    expect(hasUsdcTrustline([{ asset_code: "USDC", asset_issuer: "GOTHER" }])).toBe(false);
    expect(hasUsdcTrustline([])).toBe(false);
  });

  it("maps Contract #13 to a plain next step", () => {
    expect(plainChainError("HostError: Error(Contract, #13)")).toContain(
      "Make ready to receive",
    );
    expect(normalizeSellerName(" Mama  Ebuka ")).toBe("mama ebuka");
  });
});
