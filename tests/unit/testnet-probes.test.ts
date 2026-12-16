import { describe, expect, it } from "vitest";
import {
  probeAmountStroops,
  probeRequestError,
  UNAPPROVED_PROBE_STROOPS,
} from "@/lib/testnet/probes";

const cap = 20_000_000n; // 2 USDC
const probeDestination = "GSPONSORCONTROLLEDACCOUNT";

describe("refusal probe amounts", () => {
  it("unapproved probe is fixed small, ignoring typed amount 5", () => {
    expect(probeAmountStroops("unapproved", cap)).toBe(UNAPPROVED_PROBE_STROOPS);
    expect(probeAmountStroops("unapproved", cap)).toBeLessThan(cap);
  });
  it("over-cap probe is cap plus a little", () => {
    expect(probeAmountStroops("over-cap", cap)).toBe(cap + 1_000_000n);
  });
});

describe("probeRequestError", () => {
  it("accepts unapproved probe to controlled account with no seller", () => {
    expect(probeRequestError({
      probe: "unapproved", destination: probeDestination,
      amountStroops: UNAPPROVED_PROBE_STROOPS, capStroops: cap,
      probeDestination, sellerApproved: false,
    })).toBeNull();
  });
  it("rejects unapproved probe naming a seller or paying elsewhere", () => {
    expect(probeRequestError({
      probe: "unapproved", sellerId: "s1", destination: probeDestination,
      amountStroops: UNAPPROVED_PROBE_STROOPS, capStroops: cap,
      probeDestination, sellerApproved: true,
    })).toMatch(/must not name/);
    expect(probeRequestError({
      probe: "unapproved", destination: "GRELAYER",
      amountStroops: UNAPPROVED_PROBE_STROOPS, capStroops: cap,
      probeDestination, sellerApproved: false,
    })).toMatch(/controlled test account/);
  });
  it("rejects typed amount leaking into either probe", () => {
    expect(probeRequestError({
      probe: "unapproved", destination: probeDestination,
      amountStroops: 50_000_000n, capStroops: cap,
      probeDestination, sellerApproved: false,
    })).toMatch(/0\.1/);
    expect(probeRequestError({
      probe: "over-cap", sellerId: "s1", amountStroops: 50_000_000n,
      capStroops: cap, probeDestination, sellerApproved: true,
    })).toMatch(/cap plus 0\.1/);
  });
  it("accepts over-cap probe to approved seller at cap+", () => {
    expect(probeRequestError({
      probe: "over-cap", sellerId: "s1",
      amountStroops: cap + 1_000_000n, capStroops: cap,
      probeDestination, sellerApproved: true,
    })).toBeNull();
  });
});
