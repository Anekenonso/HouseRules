import { describe, expect, it } from "vitest";
import { resolveDatabaseEnv } from "@/lib/db/env";

const pooled = "postgresql://u:p@ep-x-pooler.aws.neon.tech/db?sslmode=require";
const direct = "postgresql://u:p@ep-x.aws.neon.tech/db?sslmode=require";

describe("resolveDatabaseEnv", () => {
  it("prefers DATABASE_URL", () => {
    const r = resolveDatabaseEnv({ DATABASE_URL: pooled, POSTGRES_URL: direct });
    expect(r).toMatchObject({ url: pooled, source: "DATABASE_URL" });
  });

  it("empty DATABASE_URL does not shadow POSTGRES_URL alias", () => {
    const r = resolveDatabaseEnv({ DATABASE_URL: "", POSTGRES_URL: pooled });
    expect(r).toMatchObject({ url: pooled, source: "POSTGRES_URL" });
    expect(r.ignored).toContain("DATABASE_URL");
  });

  it("falls back to unpooled when pooled vars absent", () => {
    const r = resolveDatabaseEnv({ DATABASE_URL_UNPOOLED: direct });
    expect(r).toMatchObject({ url: direct, source: "DATABASE_URL_UNPOOLED" });
  });

  it("ignores placeholders and non-postgres values", () => {
    const r = resolveDatabaseEnv({
      DATABASE_URL: "<redacted>",
      POSTGRES_URL: "https://example.invalid/db",
    });
    expect(r.url).toBeNull();
    expect(r.ignored).toEqual(["DATABASE_URL", "POSTGRES_URL"]);
  });

  it("trims whitespace and quotes", () => {
    const r = resolveDatabaseEnv({ DATABASE_URL: `  "${pooled}"  ` });
    expect(r.url).toBe(pooled);
  });

  it("accepts HOUSERULES_DB_ prefixed Neon vars", () => {
    const r = resolveDatabaseEnv({
      HOUSERULES_DB_DATABASE_URL: pooled,
      HOUSERULES_DB_DATABASE_URL_UNPOOLED: direct,
    });
    expect(r).toMatchObject({ url: pooled, source: "HOUSERULES_DB_DATABASE_URL" });
    expect(r.present).toEqual([
      "HOUSERULES_DB_DATABASE_URL",
      "HOUSERULES_DB_DATABASE_URL_UNPOOLED",
    ]);
  });

  it("standard DATABASE_URL wins over prefixed variant", () => {
    const r = resolveDatabaseEnv({
      DATABASE_URL: direct,
      HOUSERULES_DB_DATABASE_URL: pooled,
    });
    expect(r).toMatchObject({ url: direct, source: "DATABASE_URL" });
  });

  it("prefixed unpooled works when pooled vars absent", () => {
    const r = resolveDatabaseEnv({ HOUSERULES_DB_DATABASE_URL_UNPOOLED: direct });
    expect(r).toMatchObject({
      url: direct,
      source: "HOUSERULES_DB_DATABASE_URL_UNPOOLED",
    });
  });

  it("no vars means demo mode", () => {
    expect(resolveDatabaseEnv({})).toEqual({
      url: null,
      source: null,
      present: [],
      ignored: [],
    });
  });
});
