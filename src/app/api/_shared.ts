/**
 * Shared API plumbing. Singletons live on globalThis so hot reloads do
 * not reset idempotency/proof/alert state. In-memory stores are
 * single-instance demo guards (see lib docs); interfaces allow a
 * DB-backed swap without route changes.
 */
import { NextResponse } from "next/server";
import { InMemoryAlertStore } from "@/lib/proof/alerts";
import { InMemoryProofStore } from "@/lib/proof/archive";
import {
  DemoBudgetGuard,
  InMemoryIdempotencyRegistry,
  SlidingWindowRateLimiter,
  relayerConfigFromEnv,
  type RelayerConfig,
} from "@/lib/stellar/relayer";

interface ApiState {
  registry: InMemoryIdempotencyRegistry;
  proofStore: InMemoryProofStore;
  alertStore: InMemoryAlertStore;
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
    globalState.__houserulesApiState = {
      registry: new InMemoryIdempotencyRegistry(),
      proofStore: new InMemoryProofStore(),
      alertStore: new InMemoryAlertStore(),
      budgetKey: "",
      budget: new DemoBudgetGuard({ maxSubmissions: 200, maxFeeStroops: 50_000_000n }),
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
