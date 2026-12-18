import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("HouseRules logo", () => {
  it("ships primary coin mark for large sizes, simplified house+check for small", () => {
    const primary = read("public/logo.svg");
    assert.ok(primary.includes("#c8f169"), "primary missing lime coin");
    assert.ok(primary.includes("m23 37"), "primary missing approval check");
    for (const path of ["public/logo-small.svg", "src/app/icon.svg"]) {
      assert.ok(existsSync(path), `${path} missing`);
      const src = read(path);
      assert.ok(src.includes("#073d2a"), `${path} missing deep pine house`);
      assert.ok(src.includes("M32 4"), `${path} missing bold house frame`);
      assert.ok(src.includes("m21 38"), `${path} missing bold small-size check`);
      assert.ok(!src.includes("<circle"), `${path} small variant must have no coin`);
    }
    const logo = read("src/components/logo.tsx");
    assert.ok(logo.includes('variant = "small"'), "header/avatar default must be small variant");
    assert.ok(logo.includes("#c8f169"), "primary variant keeps coin");
    const mono = read("public/logo-mono.svg");
    assert.ok(!mono.includes("#a8d92e") && !mono.includes("#c8f169"), "mono must be one colour");
    assert.ok(!read("src/components/brand-icon-image.tsx").includes("<circle"), "PWA/apple icons use small variant");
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
