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
import {
  DEFAULT_DAILY_FEE_BUDGET_STROOPS,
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
        maxSubmissions: 200,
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
  return json({ ok: false, network: "testnet", code, message, ...extra }, status);
}

const MAX_BODY_BYTES = 300_000;

export async function readJsonBody(
  request: Request,
): Promise<{ ok: true; body: unknown } | { ok: false; response: NextResponse }> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) {
    return { ok: false, response: errorJson(413, "body_too_large", "request body too large") };
  }
  try {
    return { ok: true, body: await request.json() };
  } catch {
    return { ok: false, response: errorJson(400, "invalid_json", "request body must be JSON") };
  }
}

/** Rate-limit bucket: client IP (proxy header) — never stored beyond the window. */
export function clientBucket(request: Request, scope: string): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || "unknown";
  return `${scope}:${ip}`;
}

/** Phase 1 is testnet-only; a public-network deployment refuses to serve. */
export function testnetGuard(): NextResponse | null {
  const network = process.env.NEXT_PUBLIC_STELLAR_NETWORK;
  if (network && network !== "testnet") {
    return errorJson(
      503,
      "testnet_only",
      "HouseRules Phase 1 APIs are testnet-only; configured network is not testnet",
    );
  }
  return null;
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
