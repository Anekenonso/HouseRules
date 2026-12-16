import { describe, expect, it } from "vitest";
import {
  dedupeSellers,
  hasUsdcTrustline,
  normalizeSellerName,
  plainChainError,
} from "@/lib/testnet/seller-readiness";
import { TESTNET } from "@/lib/testnet/constants";

describe("seller readiness", () => {
  it("keeps approved claim seller over duplicate cooling invite", () => {
    const sellers = dedupeSellers([
      { id: "a", displayName: "Mama Ebuka Store", status: "approved", claimAddress: "GD3C" },
      { id: "b", displayName: " mama  ebuka store ", status: "cooling", claimAddress: null },
    ]);
    expect(sellers).toHaveLength(1);
    expect(sellers[0].id).toBe("a");
  });

  it("detects only the pinned testnet USDC trustline", () => {
    expect(hasUsdcTrustline([{ asset_code: "USDC", asset_issuer: TESTNET.usdcIssuer }])).toBe(true);
    expect(hasUsdcTrustline([{ asset_code: "USDC", asset_issuer: "GOTHER" }])).toBe(false);
    expect(hasUsdcTrustline([])).toBe(false);
  });

  it("maps Contract #13 to a plain next step", () => {
    expect(plainChainError("HostError: Error(Contract, #13)")).toContain(
      "Sign USDC trustline with PIN",
    );
    expect(normalizeSellerName(" Mama  Ebuka ")).toBe("mama ebuka");
  });
});
