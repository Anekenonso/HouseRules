import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("mockup parity", () => {
  it("bottom nav mirrors the mockup five tabs", () => {
    const nav = read("src/components/bottom-nav.tsx");
    for (const label of ["Home", "Rules", "Pay", "Seller", "Proof"]) {
      assert.ok(nav.includes(`"${label}"`), `nav missing ${label}`);
    }
    assert.ok(!nav.includes('"Enrol"'));
  });

  it("design system carries mockup palette and fonts", () => {
    const css = read("src/app/globals.css");
    assert.ok(css.includes("#c8f169"), "lime missing");
    assert.ok(css.includes("#ffb43a"), "amber missing");
    const layout = read("src/app/layout.tsx");
    assert.ok(layout.includes("Bricolage_Grotesque"));
    assert.ok(layout.includes("Manrope"));
  });

  it("payer home follows mockup order: controls, sellers, activity, fund", () => {
    const src = read("src/components/payer-home.tsx");
    const order = ["<SpenderControls />", "Change rules or sellers", "<LiveFeed />", "<FundQuote />"];
    const positions = order.map((needle) => src.indexOf(needle));
    assert.ok(positions.every((pos) => pos >= 0), "payer section missing");
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  });

  it("seller cash-out example comes before payments received", () => {
    const src = read("src/components/seller-claim.tsx");
    assert.ok(src.indexOf("Example amount you receive") < src.indexOf("Payments received"));
    assert.ok(src.includes('variant="lime"'));
  });

  it("pricing states who pays what with no percentage", () => {
    const src = read("src/components/pricing.tsx");
    assert.ok(src.includes("Who pays what"));
    assert.ok(src.includes("Percentage taken from payments"));
    assert.ok(src.includes("For families"));
  });

  it("spender results use centred mockup panels", () => {
    const src = read("src/components/spender-pay.tsx");
    assert.ok(src.includes("<ResultPanel ok"));
    assert.ok(src.includes('title="Payment refused"'));
  });
});
