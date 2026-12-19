/**
 * GET /api/health — operator/monitoring probe (audit F-08).
 *
 * Public by design and secret-free: network label, pause switches,
 * store mode, relayer configured/paused + public key, daily budget
 * snapshot, and a live proof-store read so a dead database shows as
 * degraded (503) instead of a green lie. Point an external uptime
 * monitor at this URL; alert on non-200 or `paused: true` unexpected.
 */
import { houseRulesPaused, relayerPaused } from "@/lib/ops/guards";
import { apiStores, json } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { config, budget, storeMode, databaseEnv, proofStore } = apiStores();
  let databaseReachable: boolean | null = null;
  if (storeMode === "database") {
    try {
      await proofStore.list({ limit: 1 });
      databaseReachable = true;
    } catch {
      databaseReachable = false;
    }
  }
  const degraded = databaseReachable === false;
  return json(
    {
      ok: !degraded,
      network: process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "testnet",
      paused: houseRulesPaused(),
      relayerPaused: relayerPaused(),
      storeMode,
      databaseEnv,
      databaseReachable,
      relayer: {
        configured: config.configured,
        status: config.reason,
        publicKey: config.relayerPublicKey,
        dailyMaxSubmissions: config.dailyMaxSubmissions,
        dailyFeeBudgetStroops: config.dailyFeeBudgetStroops.toString(),
        rateLimitPerMinute: config.rateLimitPerMinute,
        budget: budget.snapshot(),
      },
    },
    degraded ? 503 : 200,
  );
}
