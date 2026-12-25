/**
 * Shared API plumbing. Singletons live on globalThis so hot reloads do
 * not reset idempotency/proof/alert state.
 *
 * Store selection: when DATABASE_URL is configured the DB-backed
 * stores (src/lib/db/stores.ts, migration in drizzle/) serve proof,
 * alerts, and relayer idempotency across instances. Without it the
 * labelled in-memory single-instance demo stores serve the zero-secret
 * demo — state resets on restart and must not be pitched as durable.
 */
import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { resolveDatabaseEnv, type DatabaseEnvResolution } from "@/lib/db/env";
import {
  DbAlertStore,
  DbIdempotencyRegistry,
  DbProofStore,
} from "@/lib/db/stores";
import { InMemoryAlertStore, recordAlert, type AlertStore } from "@/lib/proof/alerts";
import { InMemoryProofStore, type ProofStore } from "@/lib/proof/archive";
import { activeNetwork } from "@/lib/stellar/network";
import {
  DEFAULT_DAILY_FEE_BUDGET_STROOPS,
  DEFAULT_DAILY_MAX_SUBMISSIONS,
  DemoBudgetGuard,
  InMemoryIdempotencyRegistry,
  SlidingWindowRateLimiter,
  type IdempotencyRegistry,
  relayerConfigFromEnv,
  type RelayerConfig,
} from "@/lib/stellar/relayer";

export type StoreMode = "database" | "in_memory_demo";

interface ApiState {
  storeMode: StoreMode;
  databaseEnv: Omit<DatabaseEnvResolution, "url">;
  registry: IdempotencyRegistry;
  proofStore: ProofStore;
  alertStore: AlertStore;
  budgetKey: string;
  budget: DemoBudgetGuard;
  limiterKey: string;
  rateLimiter: SlidingWindowRateLimiter;
}

const globalState = globalThis as typeof globalThis & {
  __houserulesApiState?: ApiState;
};

function state(): ApiState {
  if (!globalState.__houserulesApiState) {
    const resolved = resolveDatabaseEnv();
    const database = resolved.url ? db(resolved.url) : null;
    globalState.__houserulesApiState = {
      storeMode: resolved.url ? "database" : "in_memory_demo",
      databaseEnv: {
        source: resolved.source,
        present: resolved.present,
        ignored: resolved.ignored,
      },
      registry: database
        ? new DbIdempotencyRegistry(database)
        : new InMemoryIdempotencyRegistry(),
      proofStore: database ? new DbProofStore(database) : new InMemoryProofStore(),
      alertStore: database ? new DbAlertStore(database) : new InMemoryAlertStore(),
      budgetKey: "",
      budget: new DemoBudgetGuard({
        maxSubmissions: DEFAULT_DAILY_MAX_SUBMISSIONS,
        maxFeeStroops: DEFAULT_DAILY_FEE_BUDGET_STROOPS,
      }),
      limiterKey: "",
      rateLimiter: new SlidingWindowRateLimiter({ limit: 10 }),
    };
  }
  return globalState.__houserulesApiState;
}

export function apiStores(config: RelayerConfig = relayerConfigFromEnv()) {
  const s = state();
  const budgetKey = `${config.dailyMaxSubmissions}:${config.dailyFeeBudgetStroops}`;
  if (s.budgetKey !== budgetKey) {
    s.budgetKey = budgetKey;
    s.budget = new DemoBudgetGuard({
      maxSubmissions: config.dailyMaxSubmissions,
      maxFeeStroops: config.dailyFeeBudgetStroops,
    });
  }
  const limiterKey = String(config.rateLimitPerMinute);
  if (s.limiterKey !== limiterKey) {
    s.limiterKey = limiterKey;
    s.rateLimiter = new SlidingWindowRateLimiter({
      limit: config.rateLimitPerMinute,
    });
  }
  return { ...s, config };
}

export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export function errorJson(
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): NextResponse {
  return json({ ok: false, network: activeNetwork().name, code, message, ...extra }, status);
}

const MAX_BODY_BYTES = 300_000;

/**
 * Streaming body cap (F-07): content-length is advisory only, so the
 * body is read chunk by chunk and refused past the cap — a chunked
 * request cannot bypass it.
 */
export async function readJsonBody(
  request: Request,
): Promise<{ ok: true; body: unknown } | { ok: false; response: NextResponse }> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) {
    return { ok: false, response: errorJson(413, "body_too_large", "request body too large") };
  }
  try {
    if (!request.body) return { ok: true, body: await request.json() };
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, response: errorJson(413, "body_too_large", "request body too large") };
      }
      chunks.push(value);
    }
    const text = new TextDecoder().decode(
      chunks.reduce((acc, chunk) => {
        const next = new Uint8Array(acc.byteLength + chunk.byteLength);
        next.set(acc);
        next.set(chunk, acc.byteLength);
        return next;
      }, new Uint8Array()),
    );
    return { ok: true, body: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: errorJson(400, "invalid_json", "request body must be JSON") };
  }
}

/**
 * Rate-limit bucket from the trusted proxy hop (F-07): platform-set
 * headers first, else the LAST x-forwarded-for entry (appended by the
 * nearest proxy) — never the client-spoofable first entry.
 */
export function clientBucket(request: Request, scope: string): string {
  const trusted =
    request.headers.get("x-vercel-forwarded-for") ??
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",").at(-1);
  return `${scope}:${trusted?.trim() || "unknown"}`;
}

const actorLimiters = new Map<string, SlidingWindowRateLimiter>();

/**
 * Per-actor rate limit for fee-spending session actions (F-11:
 * admin/activate/trustline/invites). Returns a 429 response or null.
 */
export function actorRateLimit(
  scope: string,
  actorId: string,
  limitPerMinute: number,
): NextResponse | null {
  const key = `${scope}:${limitPerMinute}`;
  let limiter = actorLimiters.get(key);
  if (!limiter) {
    limiter = new SlidingWindowRateLimiter({ limit: limitPerMinute });
    actorLimiters.set(key, limiter);
  }
  return limiter.checkAndRecord(`${scope}:${actorId}`).allowed
    ? null
    : errorJson(429, "rate_limited", "too many requests; wait a minute and try again");
}

/**
 * Network guard: the deployment serves exactly one configured network
 * (testnet by default; mainnet only via NEXT_PUBLIC_STELLAR_NETWORK=
 * public). A misconfigured network/endpoint refuses to serve rather
 * than mixing networks.
 */
export function networkGuard(): NextResponse | null {
  try {
    activeNetwork();
    return null;
  } catch (error) {
    return errorJson(
      503,
      "network_misconfigured",
      error instanceof Error ? error.message : "network is misconfigured",
    );
  }
}

/** Shared relayer alert sink: DB store + optional webhook. */
export function alertSink(stores: { alertStore: AlertStore }) {
  return (event: {
    type: "relayer_failure" | "refusal" | "budget" | "system";
    severity: "info" | "warn" | "critical";
    code: string;
    txHash?: string;
    refusalCode?: number;
  }) => {
    void recordAlert(
      {
        type: event.type,
        severity: event.severity,
        code: event.code,
        txHash: event.txHash,
        refusalCode: event.refusalCode,
      },
      { store: stores.alertStore, webhookUrl: process.env.ALERT_WEBHOOK_URL },
    ).catch(() => undefined);
  };
}

/** @deprecated Use networkGuard; kept for consolidation with PR #36. */
export const testnetGuard = networkGuard;
