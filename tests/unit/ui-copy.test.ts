import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return tsxFiles(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

describe("UI copy", () => {
  it("uses a route-aware badge and plain bottom navigation", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    const chrome = readFileSync("src/components/app-chrome.tsx", "utf8");
    assert.ok(layout.includes("<AppHeader />"));
    assert.ok(layout.includes("<RouteAwareNav />"));
    assert.ok(chrome.includes("return <BottomNav />"));
    assert.ok(!chrome.includes("AppNav"));
    // Badge wording is gated on the mainnet env in one module; the
    // header must read it from there, never hard-code real-money copy.
    assert.ok(chrome.includes("NETWORK_LABELS.badge"));
    assert.ok(chrome.includes("NETWORK_LABELS.demoBadge"));
    assert.ok(!chrome.includes("Live · real money"));
    const nav = readFileSync("src/components/bottom-nav.tsx", "utf8");
    for (const label of ["Home", "Rules", "Pay", "Seller", "Proof"]) {
      assert.ok(nav.includes(`["${label}",`), `missing ${label} tab`);
    }
    // Household routes keep the same five tabs, anchored into sections.
    assert.ok(nav.includes('["Rules", "/household#payer-controls"]'));
    assert.ok(nav.includes('["Pay", "/household#pay-approved-seller"]'));
    assert.ok(nav.includes('["Seller", "/household#seller-claim"]'));
    assert.ok(!nav.includes('"Household"'));
    assert.ok(!nav.includes('"Demo"'));
    // Nav never routes into the guided-example screens.
    for (const demoRoute of ['"/payer/rules"', '"/spender/pay"', '"/seller/claim"']) {
      assert.ok(!nav.includes(demoRoute), `nav still routes to ${demoRoute}`);
    }
  });

  it("homepage is the real product — no dummy/example/testnet copy", () => {
    const home = readFileSync("src/app/page.tsx", "utf8");
    for (const dummy of ["Example", "example", "testnet", "Testnet", "dummy", "DEMO", "guided"]) {
      assert.ok(!home.includes(dummy), `homepage still contains ${dummy}`);
    }
    assert.ok(home.includes("Open your household"));
    const chrome = readFileSync("src/components/app-chrome.tsx", "utf8");
    assert.ok(chrome.includes('pathname === "/"'), "homepage must carry no dummy badge");
  });

  it("keeps surviving jargon out of user-facing copy", () => {
    const files = [
      "src/lib/demo-data.ts",
      "src/lib/testnet/payment-receipt.ts",
      "src/components/bottom-nav.tsx",
      "src/components/app-chrome.tsx",
      "src/components/seller-claim.tsx",
      "src/components/spender-pay.tsx",
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      for (const jargon of ["claim balance", "downstream", "hashless", "ruled account", "claim address"]) {
        assert.ok(!source.toLowerCase().includes(jargon), `${file} still says "${jargon}"`);
      }
    }
  });

  it("has no literal unicode escapes in JSX text", () => {
    // \uXXXX is only decoded inside JS strings. In JSX text it renders
    // verbatim (the demo badge shipped "Demo \\u00b7 testnet" on phones).
    for (const file of tsxFiles("src/app")) {
      const source = readFileSync(file, "utf8");
      assert.doesNotMatch(
        source,
        />[^<{]*\\u[0-9a-fA-F]{4}/,
        `${file} contains a literal \\u escape in JSX text`,
      );
    }
    for (const file of tsxFiles("src/components")) {
      const source = readFileSync(file, "utf8");
      assert.doesNotMatch(
        source,
        />[^<{]*\\u[0-9a-fA-F]{4}/,
        `${file} contains a literal \\u escape in JSX text`,
      );
    }
  });
});
