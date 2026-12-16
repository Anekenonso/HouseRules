import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { householdNextStep } from "@/lib/testnet/next-step";

const ui = readFileSync("src/components/testnet-flow.tsx", "utf8");
const chainClient = readFileSync("src/lib/testnet/chain-client.ts", "utf8");

const activeMembers = [
  { role: "payer", status: "active" },
  { role: "spender", status: "active" },
];
const approvedSeller = (trustlineReady: boolean | null) => [
  {
    id: "seller-1",
    displayName: "Mama Ebuka Store",
    status: "approved",
    claimAddress: "GD3CBTKDDLEV2MRX2S3B2PLUEPMPWVWUK4JWR6FZCJORPNXJPKASTVZJ",
    trustlineReady,
  },
];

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

  it("blocks payment next-step when approved seller has no trustline (account already funded)", () => {
    // Austin's live state: ruled account active/funded, seller claim has
    // XLM but no USDC trustline, so payment simulation hits Contract #13.
    expect(
      householdNextStep({
        actorRole: "spender",
        smartAccount: "CACCOUNT",
        members: activeMembers,
        sellers: approvedSeller(false),
      }),
    ).toMatchObject({
      title: "Seller not ready to receive",
      action: "switch-seller",
    });
    expect(
      householdNextStep({
        actorRole: "payer",
        smartAccount: null,
        members: activeMembers,
        sellers: approvedSeller(false),
      }),
    ).toMatchObject({ action: "switch-seller" });
    expect(
      householdNextStep({
        actorRole: "seller",
        smartAccount: "CACCOUNT",
        members: activeMembers,
        sellers: approvedSeller(false),
      }),
    ).toMatchObject({ title: "Next: make ready to receive", action: "trustline" });
  });

  it("still gates when a duplicate cooling seller invite is present", () => {
    expect(
      householdNextStep({
        actorRole: "spender",
        smartAccount: "CACCOUNT",
        members: activeMembers,
        sellers: [
          ...approvedSeller(false),
          {
            id: "seller-2",
            displayName: " mama  ebuka store ",
            status: "cooling",
            claimAddress: null,
            trustlineReady: false,
          },
        ],
      }),
    ).toMatchObject({ action: "switch-seller" });
  });

  it("allows payment next-step only once trustline is ready; unknown does not hard-block", () => {
    expect(
      householdNextStep({
        actorRole: "spender",
        smartAccount: "CACCOUNT",
        members: activeMembers,
        sellers: approvedSeller(true),
      }),
    ).toMatchObject({ title: "Next: make the first payment", action: "pay" });
    expect(
      householdNextStep({
        actorRole: "seller",
        smartAccount: "CACCOUNT",
        members: activeMembers,
        sellers: approvedSeller(true),
      }),
    ).toMatchObject({ action: "switch-spender" });
    // null = Horizon read failed; server re-check + plainChainError backstop.
    expect(
      householdNextStep({
        actorRole: "spender",
        smartAccount: "CACCOUNT",
        members: activeMembers,
        sellers: approvedSeller(null),
      }),
    ).toMatchObject({ action: "pay" });
  });

  it("disables payment and over-cap check, warns, and shows seller readiness in UI", () => {
    expect(ui).toContain("const trustlineBlocked = selectedSeller?.trustlineReady === false");
    expect(ui).toContain("disabled={busy || !sellerId || !smartAccount || trustlineBlocked || (needsPin && !pin)}");
    // Both the payment button and the over-cap probe carry the gate.
    expect(ui.match(/trustlineBlocked \|\| \(needsPin/g)).toHaveLength(2);
    expect(ui).toContain("is not ready to receive yet");
    expect(ui).toContain("so payment is paused here");
    expect(ui).toContain("✓ Ready to receive test dollars.");
    expect(ui).toContain("Not ready to receive yet.");
    expect(ui).toContain("trustlineReady?: boolean | null");
  });

  it("maps simulation Contract #13 to plainChainError in chain-client and run banner", () => {
    expect(chainClient).toContain('import { plainChainError } from "./seller-readiness"');
    expect(chainClient).toContain("throw new Error(plainChainError(sim0.error))");
    expect(chainClient).toContain("const plain = plainChainError(sim1.error)");
    expect(ui).toContain('import { plainChainError } from "@/lib/testnet/seller-readiness"');
    expect(ui).toContain("detail: plainChainError(error instanceof Error ? error.message");
  });

  it("renders the approved-seller payment card once", () => {
    expect(ui.match(/>Pay a seller<\/h2>/g)).toHaveLength(1);
    expect(ui.match(/<SpenderPaymentCard/g)).toHaveLength(1);
    expect(ui).toContain("Switch role on this phone");
    expect(ui).toContain("Pending invites");
  });
});

describe("testnet PIN placement and clearing", () => {
  it("puts spender PIN after seller and amount, immediately before signing", () => {
    const seller = ui.indexOf('label="1. Approved seller"');
    const amount = ui.indexOf('label="2. Amount (test dollars)"');
    const pin = ui.indexOf('label="3. Spender PIN"');
    const sign = ui.indexOf("4. Confirm payment");
    expect(seller).toBeGreaterThan(-1);
    expect(amount).toBeGreaterThan(seller);
    expect(pin).toBeGreaterThan(amount);
    expect(sign).toBeGreaterThan(pin);
    expect(ui).not.toContain("PIN to sign on this phone");
    expect(ui).not.toContain('id="unlock-pin"');
  });

  it("uses role-specific PIN fields inside seller, payer, and recovery cards", () => {
    expect(ui).toContain('id="seller-pin"');
    expect(ui).toContain('label="Seller PIN"');
    expect(ui).toContain('id="payer-pin"');
    expect(ui).toContain('label="Payer PIN"');
    expect(ui).toContain('label={`${activeRecoveryTarget.role} PIN`}');
    expect(ui.indexOf('label="Seller PIN"')).toBeLessThan(
      ui.lastIndexOf("Make ready to receive"),
    );
    expect(ui.indexOf('id="payer-pin"')).toBeLessThan(ui.indexOf('admin("pause")'));
  });

  it("clears PIN on role switch and after actions", () => {
    expect(ui).toMatch(/setPin\(""\);\s+setConfirmRevoke\(false\);\s+await run\(`Switching to/);
    expect(ui).toMatch(/finally \{\s+setPin\(""\);\s+setConfirmRevoke\(false\);\s+setBusyLabel\(null\);/);
    expect(ui).toContain("clears any PIN typed for the previous role");
    expect(ui).toContain("It clears after you confirm and when you switch role");
  });

  it("shows next step and role action before household status and role switcher", () => {
    const next = ui.indexOf("{nextStep.title}");
    const payment = ui.indexOf("<SpenderPaymentCard");
    const status = ui.indexOf("People and sellers");
    const switcher = ui.indexOf("<RoleSwitcher");
    expect(next).toBeGreaterThan(-1);
    expect(payment).toBeGreaterThan(next);
    expect(status).toBeGreaterThan(payment);
    expect(switcher).toBeGreaterThan(status);
    expect(ui).toContain("{actorName} · {actor.role} · test preview");
    expect(ui).not.toContain("Now acting as");
  });
});


describe("paused, revoked, and post-payment guidance", () => {
  it("never says a paused spender still needs to accept an invite", () => {
    for (const actorRole of ["payer", "spender", "seller"] as const) {
      const step = householdNextStep({
        actorRole,
        smartAccount: "CACCOUNT",
        chainStatus: "paused",
        paymentCount: 2,
        members: [
          { role: "payer", status: "active" },
          { role: "spender", status: "paused" },
        ],
        sellers: approvedSeller(true),
      });
      expect(step.title).toContain("paused");
      expect(step.title).not.toContain("accept");
    }
  });

  it("distinguishes invited, revoked, and already-paid households", () => {
    expect(householdNextStep({
      actorRole: "payer", smartAccount: null,
      members: [{ role: "payer", status: "active" }, { role: "spender", status: "invited" }],
      sellers: [],
    }).title).toContain("Waiting for the spender");
    expect(householdNextStep({
      actorRole: "spender", smartAccount: "CACCOUNT", chainStatus: "revoked",
      members: [{ role: "payer", status: "active" }, { role: "spender", status: "revoked" }],
      sellers: approvedSeller(true),
    }).title).toContain("revoked");
    expect(householdNextStep({
      actorRole: "payer", smartAccount: "CACCOUNT", chainStatus: "active", paymentCount: 2,
      members: activeMembers, sellers: approvedSeller(true),
    }).title).toBe("Household is active");
    expect(householdNextStep({
      actorRole: "seller", smartAccount: "CACCOUNT", chainStatus: "active", paymentCount: 2,
      members: activeMembers, sellers: approvedSeller(true),
    }).title).not.toContain("first payment");
  });
});
