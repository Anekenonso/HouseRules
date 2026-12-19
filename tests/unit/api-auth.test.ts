import { describe, expect, it } from "vitest";
import { checkWriteAuth } from "@/lib/api-auth";

const TOKEN = "test-write-token-at-least-32-chars-long";

function req(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/proof", {
    method: "POST",
    headers,
  });
}

describe("write auth (proof/alerts POST)", () => {
  it("accepts the configured Bearer token", () => {
    const result = checkWriteAuth(req({ authorization: `Bearer ${TOKEN}` }), {
      API_WRITE_TOKEN: TOKEN,
      NODE_ENV: "production",
    });
    expect(result).toEqual({ ok: true, mode: "token" });
  });

  it("rejects missing and wrong tokens with 401", () => {
    const env = { API_WRITE_TOKEN: TOKEN, NODE_ENV: "production" };
    expect(checkWriteAuth(req(), env)).toMatchObject({ ok: false, status: 401 });
    expect(
      checkWriteAuth(req({ authorization: "Bearer wrong" }), env),
    ).toMatchObject({ ok: false, status: 401, code: "unauthorized" });
    expect(
      checkWriteAuth(req({ authorization: TOKEN }), env),
    ).toMatchObject({ ok: false, status: 401 });
  });

  it("refuses writes in production when no token is configured (503)", () => {
    expect(checkWriteAuth(req(), { NODE_ENV: "production" })).toMatchObject({
      ok: false,
      status: 503,
      code: "write_auth_not_configured",
    });
  });

  it("refuses a short production token as misconfigured (503)", () => {
    expect(
      checkWriteAuth(req({ authorization: "Bearer s3cret-token" }), {
        API_WRITE_TOKEN: "s3cret-token",
        NODE_ENV: "production",
      }),
    ).toMatchObject({ ok: false, status: 503, code: "write_auth_weak" });
  });

  it("never dev-opens on a non-testnet network, whatever NODE_ENV says", () => {
    expect(
      checkWriteAuth(req(), {
        NODE_ENV: "development",
        NEXT_PUBLIC_STELLAR_NETWORK: "public",
      }),
    ).toMatchObject({ ok: false, status: 503 });
  });

  it("stays labelled dev-open locally with no token (zero-secret demo)", () => {
    expect(checkWriteAuth(req(), { NODE_ENV: "development" })).toEqual({
      ok: true,
      mode: "dev_open",
    });
  });
});
