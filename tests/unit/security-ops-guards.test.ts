import { describe, expect, it } from "vitest";
import {
  checkSameOrigin,
  houseRulesPaused,
  mainnetRelayerLimitIssues,
  readJsonBodyLimited,
  relayerPaused,
  sessionActorAllowed,
  trustedClientBucket,
  ttlVerdict,
} from "@/lib/ops/guards";
import { paymentIntentSchema } from "@/lib/stellar/payment";

describe("incident pause kill switches", () => {
  it("defaults open and honours explicit flags", () => {
    expect(houseRulesPaused({})).toBe(false);
    expect(relayerPaused({})).toBe(false);
    expect(relayerPaused({ RELAYER_PAUSED: "1" })).toBe(true);
    expect(relayerPaused({ HOUSERULES_PAUSED: "true" })).toBe(true);
    expect(houseRulesPaused({ HOUSERULES_PAUSED: "0" })).toBe(false);
  });
});

describe("same-origin write check (CSRF)", () => {
  const env = { NEXT_PUBLIC_APP_URL: "https://houserules-pay.vercel.app" };
  function post(headers: Record<string, string> = {}): Request {
    return new Request("https://houserules-pay.vercel.app/api/testnet/payment", {
      method: "POST",
      headers,
    });
  }
  it("allows same-origin POST and any GET", () => {
    expect(checkSameOrigin(post({ origin: "https://houserules-pay.vercel.app" }), env).ok).toBe(true);
    expect(
      checkSameOrigin(new Request("https://houserules-pay.vercel.app/api/testnet/household"), env).ok,
    ).toBe(true);
  });
  it("refuses cross-origin and origin-less POST", () => {
    expect(checkSameOrigin(post({ origin: "https://evil.example" }), env)).toMatchObject({
      ok: false,
      code: "cross_origin_write",
    });
    expect(checkSameOrigin(post(), env).ok).toBe(false);
  });
});

describe("trusted client bucket", () => {
  it("prefers platform headers over spoofable x-forwarded-for", () => {
    const req = new Request("http://localhost/api/relayer", {
      headers: {
        "x-forwarded-for": "1.2.3.4, 5.6.7.8",
        "x-vercel-forwarded-for": "9.9.9.9",
      },
    });
    expect(trustedClientBucket(req, "relayer")).toBe("relayer:9.9.9.9");
  });
  it("falls back to the last forwarded hop, never the first", () => {
    const req = new Request("http://localhost/api/relayer", {
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
    });
    expect(trustedClientBucket(req, "relayer")).toBe("relayer:5.6.7.8");
  });
});

describe("streaming JSON body cap", () => {
  it("parses a small body and refuses an oversized chunked body", async () => {
    const small = new Request("http://localhost/x", {
      method: "POST",
      body: JSON.stringify({ ok: true }),
      headers: { "content-type": "application/json" },
    });
    await expect(readJsonBodyLimited(small, 1024)).resolves.toEqual({
      ok: true,
      body: { ok: true },
    });
    const big = new Request("http://localhost/x", {
      method: "POST",
      body: JSON.stringify({ blob: "x".repeat(4096) }),
      headers: { "content-type": "application/json" },
    });
    await expect(readJsonBodyLimited(big, 1024)).resolves.toMatchObject({
      ok: false,
      status: 413,
      code: "body_too_large",
    });
  });
});

describe("session actor status rule", () => {
  it("revoked spender and removed seller lose access immediately", () => {
    expect(sessionActorAllowed("spender", "revoked")).toBe(false);
    expect(sessionActorAllowed("seller", "removed")).toBe(false);
    expect(sessionActorAllowed("spender", "active")).toBe(true);
    expect(sessionActorAllowed("spender", "paused")).toBe(true);
    expect(sessionActorAllowed("seller", "approved")).toBe(true);
    expect(sessionActorAllowed("payer", "active")).toBe(true);
    expect(sessionActorAllowed("payer", null)).toBe(false);
  });
});

describe("TTL keeper classification", () => {
  const day = 17_280;
  it("warns under 7 days, critical under 3, archived at zero", () => {
    expect(ttlVerdict(100 * day, 0).verdict).toBe("ok");
    expect(ttlVerdict(6 * day, 0).verdict).toBe("warn");
    expect(ttlVerdict(2 * day, 0).verdict).toBe("critical");
    expect(ttlVerdict(10, 10).verdict).toBe("archived_or_missing");
    expect(ttlVerdict(null, 10).verdict).toBe("archived_or_missing");
  });
});

describe("mainnet relayer limit validation", () => {
  it("accepts pilot values and flags unset or oversized ones", () => {
    expect(
      mainnetRelayerLimitIssues({
        RELAYER_DAILY_MAX_SUBMISSIONS: "60",
        RELAYER_DAILY_FEE_BUDGET_STROOPS: "120000000",
        RELAYER_RATE_LIMIT_PER_MINUTE: "5",
      }),
    ).toEqual([]);
    expect(mainnetRelayerLimitIssues({}).length).toBe(3);
    expect(
      mainnetRelayerLimitIssues({
        RELAYER_DAILY_MAX_SUBMISSIONS: "200",
        RELAYER_DAILY_FEE_BUDGET_STROOPS: "500000000",
        RELAYER_RATE_LIMIT_PER_MINUTE: "10",
      }).length,
    ).toBe(3);
  });
});

describe("payment intent amount gate (zero/negative never reach the relayer)", () => {
  const base = {
    idempotencyKey: "abcdefghijklmnop",
    network: "testnet",
    smartAccount: "CBIBAV6FG3ZDA5IOOXSRMEBT3M35JIEJ6AM6LYPP7GSLNSTXEEIJIP6B",
    seller: "GATACGYVRO4ZJ5VFADUGD7RPKDT6EL3IDF4BPQXMCBCRW57CFL7XTLP4",
    token: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    signedEnvelopeXdr: "AAAA".repeat(20),
  };
  it("rejects zero and negative amounts at the API schema", () => {
    expect(paymentIntentSchema.safeParse({ ...base, amountStroops: "0" }).success).toBe(false);
    expect(paymentIntentSchema.safeParse({ ...base, amountStroops: "-1000000" }).success).toBe(false);
    expect(paymentIntentSchema.safeParse({ ...base, amountStroops: "1000000" }).success).toBe(true);
  });
});
