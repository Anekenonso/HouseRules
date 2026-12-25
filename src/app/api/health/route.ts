/**
 * GET /api/health — operator/monitoring probe.
 * Public, secret-free: pause switches, store mode, relayer status,
 * database reachability, RPC latest ledger and contract TTL remaining.
 */
import { Address, rpc, xdr } from "@stellar/stellar-sdk";
import { houseRulesPaused, relayerPaused } from "@/lib/ops/guards";
import { NETWORK } from "@/lib/testnet/constants";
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
  let latestLedger: number | null = null;
  let ttlRemaining: (number | null)[] = [];
  let minTtl: number | null = null;
  let rpcError: string | null = null;
  try {
    const server = new rpc.Server(NETWORK.rpcUrl);
    const latest = await server.getLatestLedger();
    latestLedger = latest.sequence;
    const keys = [NETWORK.contracts.recipientGuard, NETWORK.contracts.spendingLimit]
      .filter((id): id is string => Boolean(id))
      .map((id) =>
      xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract: Address.fromString(id).toScAddress(),
          key: xdr.ScVal.scvLedgerKeyContractInstance(),
          durability: xdr.ContractDataDurability.persistent,
        }),
      ),
    );
    const entries = await server.getLedgerEntries(...keys);
    ttlRemaining = entries.entries.map((entry) =>
      entry.liveUntilLedgerSeq ? entry.liveUntilLedgerSeq - latest.sequence : null,
    );
    minTtl = ttlRemaining.reduce<number | null>(
      (min, value) => (value === null ? min : min === null ? value : Math.min(min, value)),
      null,
    );
  } catch (error) {
    rpcError = error instanceof Error ? error.message : "rpc health check failed";
  }
  const degraded = databaseReachable === false || rpcError !== null;
  return json(
    {
      ok: !degraded,
      network: process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "testnet",
      paused: houseRulesPaused(),
      relayerPaused: relayerPaused(),
      storeMode,
      databaseEnv,
      databaseReachable,
      latestLedger,
      contractTtlRemainingLedgers: ttlRemaining,
      minContractTtlDays:
        minTtl === null ? null : Math.round(((minTtl * 5) / 86_400) * 10) / 10,
      ttlAlert: minTtl !== null && minTtl < 14 * 17_280,
      rpcError,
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
