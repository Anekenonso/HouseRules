/**
 * Write auth for POST /api/proof and POST /api/alerts.
 *
 * Bearer token from API_WRITE_TOKEN (server-only env, deployment
 * platform secrets — never in the repo or chat). Compared in constant
 * time. When the token is unset the write endpoints refuse with a
 * labelled 503 in production; in local development they stay open for
 * the zero-secret demo and say so via `mode: "dev_open"`. GET proof
 * stays public: proof rows are public by design.
 */
import { createHash, timingSafeEqual } from "node:crypto";

export type WriteAuthResult =
  | { ok: true; mode: "token" | "dev_open" }
  | { ok: false; status: 401 | 503; code: string; message: string };

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function checkWriteAuth(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): WriteAuthResult {
  const expected = env.API_WRITE_TOKEN?.trim();
  if (!expected) {
    if (env.NODE_ENV === "production") {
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
