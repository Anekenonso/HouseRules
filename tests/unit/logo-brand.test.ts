import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("HouseRules logo", () => {
  it("ships the chosen house, check and coin mark as clean vector", () => {
    for (const path of ["public/logo.svg", "src/app/icon.svg", "src/components/logo.tsx"]) {
      assert.ok(existsSync(path), `${path} missing`);
      const src = read(path);
      assert.ok(src.includes("#073d2a"), `${path} missing deep pine house`);
      assert.ok(src.includes("#c8f169"), `${path} missing lime coin`);
      assert.ok(src.includes("M32 4"), `${path} missing bold house frame`);
      assert.ok(src.includes("m23 37"), `${path} missing approval check`);
    }
  });

  it("wires favicon, apple icon, manifest and PWA icons", () => {
    const layout = read("src/app/layout.tsx");
    assert.ok(layout.includes('manifest: "/manifest.webmanifest"'));
    assert.ok(layout.includes('url: "/icon.svg"'));
    assert.ok(layout.includes('url: "/apple-icon"'));
    const manifest = read("src/app/manifest.ts");
    assert.ok(manifest.includes("/pwa-icon-192"));
    assert.ok(manifest.includes("/pwa-icon-512"));
    assert.ok(existsSync("src/app/apple-icon.tsx"));
    assert.ok(existsSync("src/app/pwa-icon-192/route.tsx"));
    assert.ok(existsSync("src/app/pwa-icon-512/route.tsx"));
  });

  it("places the logo in header, share card, OG image and README", () => {
    assert.ok(read("src/components/app-chrome.tsx").includes("<HouseRulesLogo"));
    assert.ok(read("src/components/share-card.tsx").includes("<HouseRulesLogo"));
    assert.ok(read("src/app/opengraph-image.tsx").includes('viewBox="0 0 64 64"'));
    assert.ok(read("README.md").includes('src="public/logo.svg"'));
  });
});
