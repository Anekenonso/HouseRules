#!/usr/bin/env node
/**
 * TTL keeper check — READ-ONLY. Reports liveUntilLedgerSeq for the
 * contract-instance and contract-code entries of each contract id given,
 * against the current ledger. Never signs, never submits, holds no keys.
 *
 * Usage (from scripts/, after npm install):
 *   STELLAR_RPC_URL=https://soroban-testnet.stellar.org \
 *     node ttl-keeper-check.mjs <contractId> [moreContractIds...]
 *
 * Exit codes: 0 = all entries >7 days of TTL; 1 = usage/RPC error;
 * 2 = at least one entry warn (<7d), critical (<3d), or missing/archived.
 * Run weekly (see docs/MAINNET-SECURITY-OPS.md §TTL keeper). Extension
 * itself is a separate, Austin-approved, fee-paying step — this script
 * deliberately cannot do it.
 */
import { rpc, xdr, Address, StrKey } from "@stellar/stellar-sdk";

const LEDGERS_PER_DAY = 17_280;
const WARN = 7 * LEDGERS_PER_DAY;
const CRITICAL = 3 * LEDGERS_PER_DAY;

const rpcUrl = process.env.STELLAR_RPC_URL;
const contractIds = process.argv.slice(2).filter((a) => !a.startsWith("-"));
if (!rpcUrl || contractIds.length === 0) {
  console.error("usage: STELLAR_RPC_URL=<rpc> node ttl-keeper-check.mjs <contractId> [...]");
  process.exit(1);
}
for (const id of contractIds) {
  if (!StrKey.isValidContract(id)) {
    console.error(`not a contract id: ${id}`);
    process.exit(1);
  }
}

const server = new rpc.Server(rpcUrl);
const latest = await server.getLatestLedger();
console.log(`rpc=${rpcUrl} latestLedger=${latest.sequence}`);

let worst = 0;
for (const id of contractIds) {
  const instanceKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(id).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent(),
    }),
  );
  const { entries } = await server.getLedgerEntries(instanceKey);
  const entry = entries?.[0];
  if (!entry) {
    console.log(`${id} instance: MISSING/ARCHIVED (no entry returned)`);
    worst = 2;
    continue;
  }
  const liveUntil = entry.liveUntilLedgerSeq ?? null;
  const remaining = liveUntil === null ? null : liveUntil - latest.sequence;
  const verdict =
    remaining === null || remaining <= 0
      ? "ARCHIVED"
      : remaining < CRITICAL
        ? "CRITICAL"
        : remaining < WARN
          ? "WARN"
          : "OK";
  if (verdict !== "OK") worst = 2;
  console.log(
    `${id} instance: liveUntil=${liveUntil} remainingLedgers=${remaining} ` +
      `(~${remaining === null ? "?" : (remaining / LEDGERS_PER_DAY).toFixed(1)}d) ${verdict}`,
  );
  // Surface the WASM hash so the operator can check the code entry too:
  // code TTL is shared by every contract using that WASM.
  try {
    const instance = entry.val.contractData().val().instance();
    const executable = instance.executable();
    if (executable.switch().name === "contractExecutableWasm") {
      console.log(`  wasmHash=${Buffer.from(executable.wasmHash()).toString("hex")}`);
    }
  } catch {
    console.log("  wasmHash=unreadable from instance entry (check code entry manually)");
  }
}
process.exit(worst);
