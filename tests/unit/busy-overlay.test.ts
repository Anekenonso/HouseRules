import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "vitest";
import { busyLabelText } from "@/components/busy-overlay";

const overlay = readFileSync("src/components/busy-overlay.tsx", "utf8");
const css = readFileSync("src/app/globals.css", "utf8");
const enrol = readFileSync("src/components/enrol-surface.tsx", "utf8");
const testnet = readFileSync("src/components/testnet-flow.tsx", "utf8");

describe("busy overlay", () => {
  it("normalises progress labels for animated dots", () => {
    assert.equal(busyLabelText("Recording refusal…"), "Recording refusal");
    assert.equal(busyLabelText("Signing payment..."), "Signing payment");
    assert.equal(busyLabelText("  "), "Working");
  });

  it("is a dimmed modal popup with spinner, dots, and live label", () => {
    assert.match(overlay, /role="alertdialog"/);
    assert.match(overlay, /aria-modal="true"/);
    assert.match(overlay, /aria-busy="true"/);
    assert.match(overlay, /aria-live="polite"/);
    assert.match(overlay, /busy-spinner/);
    assert.match(overlay, /busy-dots/);
    assert.match(css, /\.busy-overlay \{[\s\S]*position: fixed;[\s\S]*background: rgb\(9 35 26 \/ 0\.58\)/);
    assert.match(css, /@keyframes busy-spin/);
    assert.match(css, /@keyframes busy-dot/);
  });

  it("holds focus, locks scroll, and honours reduced motion", () => {
    assert.match(overlay, /document\.body\.style\.overflow = "hidden"/);
    assert.match(overlay, /event\.key === "Tab"/);
    assert.match(overlay, /previouslyFocused\?\.focus/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(css, /\.busy-spinner,\s*\.busy-dots span \{\s*animation: none;/);
  });


  it("covers enrol async actions and always clears on error", () => {
    assert.match(enrol, /<BusyOverlay/);
    assert.match(enrol, /setBusyLabel\("Checking this phone…"\)/);
    assert.match(enrol, /finally \{\s*if \(!cancelled\) setBusyLabel\(null\);/);
    assert.match(enrol, /finally \{\s*setBusyLabel\(null\);/);
    assert.match(enrol, /disabled=\{busy \|\| blocked \|\| route\?\.kind === "handoff-to-browser"\}/);
  });

  it("covers testnet and invite async actions and always clears on error", () => {
    assert.match(testnet, /<BusyOverlay/);
    assert.match(testnet, /"Checking your testnet household…"/);
    assert.match(testnet, /token \? "Checking invite…" : null/);
    assert.match(testnet, /setBusyLabel\("Copying invite link…"\)/);
    assert.match(testnet, /setBusyLabel\("Refreshing household…"\)/);
    assert.match(testnet, /finally \{\s*setPin\(""\);\s*setConfirmRevoke\(false\);\s*setBusyLabel\(null\);/);
    assert.match(testnet, /finally \{\s*setPin\(""\);\s*setBusyLabel\(null\);/);
    assert.doesNotMatch(testnet, /setBusy\(/);
  });
});
