import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("colour pairing matrix", () => {
  it("essential text pairs meet the 7:1 financial target", () => {
    const pairs: Array<[string, string]> = [
      ["#0b2e21", "#ffffff"], ["#0b2e21", "#f2f7f2"],
      ["#2f4f3f", "#ffffff"], ["#2f4f3f", "#f2f7f2"], ["#2f4f3f", "#e3f6e8"],
      ["#0b5c3f", "#ffffff"], ["#073d2a", "#e3f6e8"], ["#073d2a", "#c8f169"],
      ["#ffffff", "#0b5c3f"], ["#ffffff", "#073d2a"], ["#0b2e21", "#fff3d6"],
      ["#ffffff", "#7c1d13"], ["#7c1d13", "#fdecea"], ["#e6f4ea", "#073d2a"],
      ["#12351f", "#c8f169"], ["#073d2a", "#ffffff"], ["#0b2e21", "#e3f6e8"],
    ];
    for (const [fg, bg] of pairs) assert.ok(ratio(fg, bg) >= 7, `${fg} on ${bg} is ${ratio(fg, bg).toFixed(2)}:1`);
  });
  it("secondary text pairs meet the 8:1 target", () => {
    const pairs: Array<[string, string]> = [
      ["#2f4f3f", "#ffffff"], ["#2f4f3f", "#f2f7f2"], ["#2f4f3f", "#e3f6e8"],
      ["#2f4f3f", "#f2f8f3"], ["#073d2a", "#e3f6e8"], ["#7c1d13", "#fdecea"],
      ["#0b2e21", "#dcefe2"], // disabled button label on page-2
      ["#073d2a", "#fdf8ec"], // share-card footer
    ];
    for (const [fg, bg] of pairs) assert.ok(ratio(fg, bg) >= 8, `${fg} on ${bg} is ${ratio(fg, bg).toFixed(2)}:1`);
  });
  it("no buried disabled-button or dark-scheme text", () => {
    const ui = readFileSync("src/components/ui.tsx", "utf8");
    assert.ok(!ui.includes("disabled:bg-black"), "white on black/20 was ~1.73:1");
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    assert.ok(layout.includes('colorScheme: "light"'));
  });
  it("tokens in globals.css match the matrix", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.ok(css.includes("--color-muted: #2f4f3f"));
    assert.ok(css.includes("--color-page: #f2f7f2"));
    assert.ok(css.includes("color-scheme: light"));
    assert.ok(!css.includes("prefers-color-scheme: dark"), "dark overrides buried text; light scheme only");
  });
});
