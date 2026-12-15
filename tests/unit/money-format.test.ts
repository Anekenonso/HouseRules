import { describe, expect, it } from "vitest";
import { exactNetExit, formatNaira, formatUsd, isQuoteExpired, quoteExpiryLabel } from "@/lib/money/format";
describe("money format", () => {
  it("formats naira primary, whole and kobo", () => {
    expect(formatNaira(150000)).toBe("\u20A61,500");
    expect(formatNaira(500000)).toBe("\u20A65,000");
    expect(formatNaira(245050)).toBe("\u20A62,450.50");
    expect(formatNaira(0)).toBe("\u20A60");
    expect(formatNaira(-20000)).toBe("-\u20A6200");
  });
  it("formats dollar equivalent", () => { expect(formatUsd(3000)).toBe("$30.00"); });
  it("exact-net exit: 10,000 - 200 = 9,800", () => {
    const q = exactNetExit(1_000_000, 20_000, "2026-12-15T13:00:00.000Z");
    expect(q.netKobo).toBe(980_000);
    expect(formatNaira(q.netKobo)).toBe("\u20A69,800");
  });
  it("rejects fee >= gross and non-integer money", () => {
    expect(() => exactNetExit(100, 100, "2026-12-15T13:00:00.000Z")).toThrow();
    expect(() => formatNaira(10.5)).toThrow();
  });
  it("quote expiry", () => {
    const q = exactNetExit(1_000_000, 20_000, "2026-12-15T13:00:00.000Z");
    expect(isQuoteExpired(q, new Date("2026-12-15T12:59:00.000Z"))).toBe(false);
    expect(isQuoteExpired(q, new Date("2026-12-15T13:00:00.000Z"))).toBe(true);
    expect(quoteExpiryLabel(q, new Date("2026-12-15T14:00:00.000Z"))).toContain("expired");
  });
});
