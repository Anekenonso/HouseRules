/**
 * Write auth for POST /api/proof and POST /api/alerts.
 *
 * Bearer token from API_WRITE_TOKEN (server-only env, deployment
 * platform secrets — never in the repo or chat). Compared in constant
 * time. When the token is unset the write endpoints refuse with a
 * labelled 503 in production; in local development they stay open for
 * the zero-secret demo and say so via `mode: "dev_open"`. GET proof
 * stays public: proof rows are public by design.
 *
 * Mainnet hardening (audit F-06): a production token shorter than 32
 * characters is refused as misconfigured rather than honoured, and
 * dev-open never applies when the configured network is not testnet,
 * whatever NODE_ENV says.
 */
import { createHash, timingSafeEqual } from "node:crypto";

export type WriteAuthResult =
  | { ok: true; mode: "token" | "dev_open" }
  | { ok: false; status: 401 | 503; code: string; message: string };

export const MIN_API_WRITE_TOKEN_LENGTH = 32;

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function checkWriteAuth(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): WriteAuthResult {
  const expected = env.API_WRITE_TOKEN?.trim();
  const productionLike =
    env.NODE_ENV === "production" ||
    (env.NEXT_PUBLIC_STELLAR_NETWORK !== undefined &&
      env.NEXT_PUBLIC_STELLAR_NETWORK !== "testnet");
  if (!expected) {
    if (productionLike) {
      return {
        ok: false,
        status: 503,
        code: "write_auth_not_configured",
        message:
          "API_WRITE_TOKEN is not configured on this deployment; writes are refused and nothing was stored",
      };
    }
    return { ok: true, mode: "dev_open" };
  }
  if (productionLike && expected.length < MIN_API_WRITE_TOKEN_LENGTH) {
    return {
      ok: false,
      status: 503,
      code: "write_auth_weak",
      message:
        "API_WRITE_TOKEN is too short for production (minimum 32 characters); writes are refused and nothing was stored",
    };
  }
  const header = request.headers.get("authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!presented || !timingSafeEqual(digest(presented), digest(expected))) {
    return {
      ok: false,
      status: 401,
      code: "unauthorized",
      message: "a valid Bearer API_WRITE_TOKEN is required for writes",
    };
  }
  return { ok: true, mode: "token" };
}
