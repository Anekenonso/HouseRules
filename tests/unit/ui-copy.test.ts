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
    assert.ok(chrome.includes("return <AppNav />"));
    assert.ok(chrome.includes("return <BottomNav />"));
    assert.ok(chrome.includes("Testnet · no real money"));
    assert.ok(chrome.includes("Demo · no real money"));
    assert.ok(chrome.includes('["Household", "/testnet"]'));
    assert.ok(!chrome.includes('["Payer", "/payer"]'));
    assert.ok(!chrome.includes('["Enrol", "/enrol"]'));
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
