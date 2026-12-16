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
  it("renders the demo badge separator as a character, not an escape", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    assert.ok(layout.includes("Demo · testnet · no real money"));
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
