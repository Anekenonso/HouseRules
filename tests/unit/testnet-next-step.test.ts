import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { householdNextStep } from "@/lib/testnet/next-step";

const ui = readFileSync("src/components/testnet-flow.tsx", "utf8");

describe("testnet next step", () => {
  it("tells an active spender to switch to payer and invite a seller", () => {
    expect(
      householdNextStep({
        actorRole: "spender",
        smartAccount: null,
        members: [
          { role: "payer", status: "active" },
          { role: "spender", status: "active" },
        ],
        sellers: [],
      }),
    ).toMatchObject({
      title: "Next: switch to payer and invite a seller",
      action: "switch-payer",
    });
  });

  it("preselects seller invite for payer after spender activation", () => {
    expect(
      householdNextStep({
        actorRole: "payer",
        smartAccount: null,
        members: [
          { role: "payer", status: "active" },
          { role: "spender", status: "active" },
        ],
        sellers: [],
      }),
    ).toMatchObject({ title: "Next: invite a seller", action: "invite-seller" });
  });

  it("renders the approved-seller payment card once", () => {
    expect(ui.match(/Pay approved seller/g)).toHaveLength(1);
    expect(ui.match(/<SpenderPaymentCard/g)).toHaveLength(1);
    expect(ui).toContain("Switch role on this phone");
    expect(ui).toContain("Saved pending invites on this phone");
  });
});
