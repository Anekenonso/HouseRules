import { describe, expect, it } from "vitest";
import { fundingLegStatuses } from "@/lib/funding/gates";

describe("gated funding legs", () => {
  it("labels CCTP/VTpass not_configured with no env, never live", () => {
    const legs = fundingLegStatuses({});
    expect(legs.find((l) => l.leg === "stellar_usdc")?.state).toBe("live_testnet");
    expect(legs.find((l) => l.leg === "cctp_usdc_in")?.state).toBe("not_configured");
    expect(legs.find((l) => l.leg === "vtpass_biller")?.state).toBe("not_configured");
  });

  it("configured still means gated_unverified, with honest labels", () => {
    const legs = fundingLegStatuses({
      CCTP_IRIS_API_URL: "https://iris-api-sandbox.circle.com",
      VTPASS_API_KEY: "k",
      VTPASS_PUBLIC_KEY: "PK_x",
      VTPASS_SECRET_KEY: "SK_x",
    });
    const cctp = legs.find((l) => l.leg === "cctp_usdc_in");
    expect(cctp?.state).toBe("gated_unverified");
    expect(cctp?.label).toContain("self-relayed");
    expect(cctp?.label).toContain("UNVERIFIED");
    const vtpass = legs.find((l) => l.leg === "vtpass_biller");
    expect(vtpass?.state).toBe("gated_unverified");
    expect(vtpass?.label).toContain("third-party VTU balance");
    expect(vtpass?.label).toContain("Not live");
  });
});
