/**
 * Security/ops guards shared by write routes (mainnet-readiness audit,
 * docs/MAINNET-SECURITY-OPS.md). Pure and unit-tested; no secrets, no I/O
 * except readJsonBodyLimited reading the request stream it is given.
 *
 * - Incident pause kill switches (env, checked per request so a Vercel
 *   env change + redeploy stops writes without a code change).
 * - Same-origin check for cookie-authenticated writes (CSRF defence in
 *   depth on top of SameSite=Lax; a cross-site POST form cannot set a
 *   matching Origin, and browsers always send Origin on POST).
 * - Trusted client bucket for rate limits (platform-set headers first;
 *   raw x-forwarded-for first entry is client-spoofable off-platform).
 * - Streaming JSON body cap (content-length alone is bypassed by
 *   chunked transfer encoding).
 * - Session-actor status rule (revoked spender / removed seller sessions
 *   die immediately, not at 30-day cookie expiry).
 * - TTL keeper classification + mainnet relayer limit validation.
 */

export type EnvLike = Record<string, string | undefined>;

function flagOn(value: string | undefined): boolean {
  return /^(1|true|yes|on)$/i.test(value?.trim() ?? "");
}

/** Whole-product write pause: new households, invites, accepts, activation. */
export function houseRulesPaused(env: EnvLike = process.env): boolean {
  return flagOn(env.HOUSERULES_PAUSED);
}

/** Relayer/chain-submission pause: payments, admin envelopes, relaying. */
export function relayerPaused(env: EnvLike = process.env): boolean {
  return flagOn(env.RELAYER_PAUSED) || houseRulesPaused(env);
}

export type OriginVerdict =
  | { ok: true }
  | { ok: false; code: "cross_origin_write"; message: string };

/**
 * Cookie-authenticated writes must be same-origin. Non-browser clients
 * without an Origin header are refused for these routes on purpose:
 * session cookies are a browser credential. NEXT_PUBLIC_APP_URL, when
 * set, is the only accepted origin (frozen production origin); otherwise
 * the request URL's own origin is used (local dev / preview).
 */
export function checkSameOrigin(
  request: Request,
  env: EnvLike = process.env,
): OriginVerdict {
  if (request.method === "GET" || request.method === "HEAD") return { ok: true };
  const origin = request.headers.get("origin");
  if (!origin) {
    return {
      ok: false,
      code: "cross_origin_write",
      message: "write requests must come from the HouseRules app origin",
    };
  }
  let expected: string;
  try {
    expected = new URL(env.NEXT_PUBLIC_APP_URL || request.url).origin;
  } catch {
    expected = new URL(request.url).origin;
  }
  let presented: string;
  try {
    presented = new URL(origin).origin;
  } catch {
    presented = "";
  }
  if (presented !== expected) {
    return {
      ok: false,
      code: "cross_origin_write",
      message: "write requests must come from the HouseRules app origin",
    };
  }
  return { ok: true };
}

/**
 * Rate-limit bucket from platform-set headers. On Vercel,
 * x-vercel-forwarded-for / x-real-ip are set by the platform and cannot
 * be spoofed by the client; x-forwarded-for's first entry can be, so it
 * is only a last resort and the LAST entry (closest trusted hop) wins.
 */
export function trustedClientBucket(request: Request, scope: string): string {
  const platform =
    request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim();
  if (platform) return `${scope}:${platform}`;
  const forwarded = request.headers.get("x-forwarded-for");
  const hops = forwarded?.split(",").map((h) => h.trim()).filter(Boolean) ?? [];
  return `${scope}:${hops[hops.length - 1] || "unknown"}`;
}

export const MAX_JSON_BODY_BYTES = 300_000;

export type JsonBodyResult =
  | { ok: true; body: unknown }
  | { ok: false; status: 400 | 413; code: string; message: string };

/** Read a JSON body with a hard streaming byte cap (chunked-safe). */
export async function readJsonBodyLimited(
  request: Request,
  maxBytes: number = MAX_JSON_BODY_BYTES,
): Promise<JsonBodyResult> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, code: "body_too_large", message: "request body too large" };
  }
  if (!request.body) {
    return { ok: false, status: 400, code: "invalid_json", message: "request body must be JSON" };
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return { ok: false, status: 413, code: "body_too_large", message: "request body too large" };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, body: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, status: 400, code: "invalid_json", message: "request body must be JSON" };
  }
}

/**
 * Whether a DB session may still act, given the actor row's status.
 * Payer sessions survive household pause (the payer must resume/revoke);
 * a revoked spender or removed seller loses API access immediately.
 * Paused spender keeps read access; the chain rule refuses payments.
 */
export function sessionActorAllowed(
  role: "payer" | "spender" | "seller",
  status: string | null | undefined,
): boolean {
  if (!status) return false;
  if (role === "payer") return status === "active";
  if (role === "spender") return status === "active" || status === "paused";
  return status === "approved" || status === "cooling";
}

// ---------- TTL keeper ----------

export const LEDGERS_PER_DAY = 17_280;
/** Warn when an entry has under 7 days of TTL left; extend before 3. */
export const TTL_WARN_LEDGERS = 7 * LEDGERS_PER_DAY;
export const TTL_CRITICAL_LEDGERS = 3 * LEDGERS_PER_DAY;

export type TtlVerdict = "ok" | "warn" | "critical" | "archived_or_missing";

export function ttlVerdict(
  liveUntilLedgerSeq: number | null | undefined,
  currentLedgerSeq: number,
): { verdict: TtlVerdict; ledgersRemaining: number | null } {
  if (liveUntilLedgerSeq == null || !Number.isFinite(liveUntilLedgerSeq)) {
    return { verdict: "archived_or_missing", ledgersRemaining: null };
  }
  const remaining = liveUntilLedgerSeq - currentLedgerSeq;
  if (remaining <= 0) return { verdict: "archived_or_missing", ledgersRemaining: remaining };
  if (remaining < TTL_CRITICAL_LEDGERS) return { verdict: "critical", ledgersRemaining: remaining };
  if (remaining < TTL_WARN_LEDGERS) return { verdict: "warn", ledgersRemaining: remaining };
  return { verdict: "ok", ledgersRemaining: remaining };
}

// ---------- Mainnet relayer limits ----------

/**
 * Pilot mainnet ceilings. Reservations count each envelope's MAX fee
 * (~0.33-0.37 XLM observed on testnet), so 60 submissions can reserve
 * ~22 XLM of budget while charged fees stay far lower; the fee budget
 * below (12 XLM reserved/day) is the binding cap and the relayer
 * wallet balance (20 XLM, manually refilled) is the hard backstop.
 */
export const MAINNET_RELAYER_LIMITS = {
  dailyMaxSubmissions: 60,
  dailyFeeBudgetStroops: 120_000_000, // 12 XLM of reserved max-fee/day
  rateLimitPerMinute: 5,
} as const;

/** Issues list when env limits exceed mainnet pilot ceilings. */
export function mainnetRelayerLimitIssues(env: EnvLike): string[] {
  const issues: string[] = [];
  const check = (name: string, ceiling: number) => {
    const raw = env[name];
    if (raw === undefined || raw.trim() === "") {
      issues.push(`${name} is unset; set it explicitly for mainnet (ceiling ${ceiling})`);
      return;
    }
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value <= 0) {
      issues.push(`${name} must be a positive integer`);
    } else if (value > ceiling) {
      issues.push(`${name}=${value} exceeds the mainnet pilot ceiling ${ceiling}`);
    }
  };
  check("RELAYER_DAILY_MAX_SUBMISSIONS", MAINNET_RELAYER_LIMITS.dailyMaxSubmissions);
  check("RELAYER_DAILY_FEE_BUDGET_STROOPS", MAINNET_RELAYER_LIMITS.dailyFeeBudgetStroops);
  check("RELAYER_RATE_LIMIT_PER_MINUTE", MAINNET_RELAYER_LIMITS.rateLimitPerMinute);
  return issues;
}
