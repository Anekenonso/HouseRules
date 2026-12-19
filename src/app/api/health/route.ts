import { Address, rpc, xdr } from "@stellar/stellar-sdk";
import { TESTNET } from "@/lib/testnet/constants";
import { apiStores, json } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Ops health: store mode, RPC latest ledger, and minimum TTL
 * remaining across the shared rule contracts. No secrets, no
 * balances of private accounts. Feeds uptime checks + TTL keeper.
 */
export async function GET() {
  const stores = apiStores();
  const server = new rpc.Server(TESTNET.rpcUrl);
  try {
    const latest = await server.getLatestLedger();
    const ids = [TESTNET.recipientGuard, TESTNET.spendingLimit];
    const keys = ids.map((id) =>
      xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract: Address.fromString(id).toScAddress(),
          key: xdr.ScVal.scvLedgerKeyContractInstance(),
          durability: xdr.ContractDataDurability.persistent,
        }),
      ),
    );
    const entries = await server.getLedgerEntries(...keys);
    const ttlRemaining = entries.entries.map((entry) =>
      entry.liveUntilLedgerSeq ? entry.liveUntilLedgerSeq - latest.sequence : null,
    );
    const minTtl = ttlRemaining.reduce<number | null>(
      (min, value) => (value === null ? min : min === null ? value : Math.min(min, value)),
      null,
    );
    return json({
      ok: true,
      network: "testnet",
      storeMode: stores.storeMode,
      latestLedger: latest.sequence,
      contractTtlRemainingLedgers: ttlRemaining,
      minContractTtlDays:
        minTtl === null ? null : Math.round(((minTtl * 5) / 86_400) * 10) / 10,
      ttlAlert: minTtl !== null && minTtl < 14 * 17_280,
    });
  } catch (error) {
    return json(
      {
        ok: false,
        network: "testnet",
        storeMode: stores.storeMode,
        error: error instanceof Error ? error.message : "health check failed",
      },
      503,
    );
  }
}
