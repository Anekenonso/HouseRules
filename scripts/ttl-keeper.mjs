#!/usr/bin/env node
// TTL keeper — check and extend Soroban ledger-entry lifetimes.
//
// Why this exists: every contract instance, WASM code entry and
// persistent data entry archives when its TTL runs out. An archived
// shared policy/verifier or a dormant household account stops
// working until restored — exactly the "fix it after mainnet"
// failure this repo must not ship. Contracts extend their own
// entries on access (guard/policy/account storage), but a dormant
// household touches nothing, and instance/code entries are only
// extended when a contract function that does so runs. This keeper
// is the periodic, permissionless backstop: anyone can extend any
// entry, the keeper key only pays rent/fees and holds no authority
// over any account.
//
// Usage:
//   node ttl-keeper.mjs --manifest ttl-manifest.json --check
//   KEEPER_SECRET=S... node ttl-keeper.mjs --manifest ttl-manifest.json \
//     --extend --network testnet
//   KEEPER_SECRET=S... HR_MAINNET_CONFIRM=extend-mainnet \
//     node ttl-keeper.mjs --manifest ttl-manifest.json \
//     --extend --network mainnet
//
// --check is read-only, needs no key, exits 2 if any entry is
// missing/archived or below the critical threshold, 1 if any is
// below the warning threshold (schedule it daily; alert on != 0).
// --extend extends every entry below the warning threshold to
// --extend-to ledgers (default 535679, the CLI/network maximum
// ≈ 31 days) in batches, then re-checks. The keeper secret is read
// from the environment only and never printed or written.
//
// Manifest schema: see scripts/ttl-manifest.example.json and
// docs/CONTRACTS-MAINNET.md §4. Entry inventory per household:
// smart-account instance + code, ContextRuleData(ruleIds),
// SignerData(signerIds), PolicyData(policyIds),
// PolicyLookup(policyAddresses), SignerLookup(signerLookupHashes),
// plus recipient-guard and spending-limit AccountContext(account,
// spenderRuleId) persistent entries on the shared policy contracts.
import { readFileSync } from "node:fs";
import {
  Address,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  SorobanDataBuilder,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";

const args = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const manifestPath = arg("--manifest");
const network = arg("--network", "testnet");
const doExtend = args.includes("--extend");
const extendTo = Number(arg("--extend-to", "535679"));
const warnBelow = Number(arg("--warn-below", String(7 * 17280))); // 7 days
const criticalBelow = Number(arg("--critical-below", String(2 * 17280)));
if (!manifestPath) {
  console.error("usage: ttl-keeper.mjs --manifest <file> [--check|--extend] [--network testnet|mainnet]");
  process.exit(64);
}
if (!["testnet", "mainnet"].includes(network)) throw new Error("network must be testnet|mainnet");
const passphrase = network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
const rpcUrl =
  arg("--rpc-url") ??
  (network === "mainnet"
    ? "https://mainnet.sorobanrpc.com"
    : "https://soroban-testnet.stellar.org");
const server = new rpc.Server(rpcUrl);
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
if (manifest.network && manifest.network !== network) {
  throw new Error(`manifest network ${manifest.network} != --network ${network}`);
}

const scAddress = (id) => Address.fromString(id).toScAddress();
const enumKey = (variant, ...fields) =>
  xdr.ScVal.scvVec([nativeToScVal(variant, { type: "symbol" }), ...fields]);
const addrVal = (id) => nativeToScVal(id, { type: "address" });
const u32Val = (n) => nativeToScVal(n, { type: "u32" });

function instanceKey(id) {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: scAddress(id),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
}
function codeKey(wasmHashHex) {
  return xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasmHashHex, "hex") }),
  );
}
function dataKey(contractId, keyScVal) {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: scAddress(contractId),
      key: keyScVal,
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
}

function collectEntries() {
  const entries = [];
  const add = (label, key) => entries.push({ label, key });
  for (const c of manifest.sharedContracts ?? []) {
    add(`${c.name}:instance`, instanceKey(c.id));
    if (c.wasmHash) add(`${c.name}:code`, codeKey(c.wasmHash));
  }
  if (manifest.smartAccountWasmHash) {
    add("smart-account:code", codeKey(manifest.smartAccountWasmHash));
  }
  for (const a of manifest.accounts ?? []) {
    const tag = a.label ?? a.id.slice(0, 8);
    add(`${tag}:instance`, instanceKey(a.id));
    for (const id of a.ruleIds ?? [0, 1])
      add(`${tag}:ContextRuleData(${id})`, dataKey(a.id, enumKey("ContextRuleData", u32Val(id))));
    for (const id of a.signerIds ?? [])
      add(`${tag}:SignerData(${id})`, dataKey(a.id, enumKey("SignerData", u32Val(id))));
    for (const id of a.policyIds ?? [])
      add(`${tag}:PolicyData(${id})`, dataKey(a.id, enumKey("PolicyData", u32Val(id))));
    for (const p of a.policyAddresses ?? [])
      add(`${tag}:PolicyLookup(${p.slice(0, 8)})`, dataKey(a.id, enumKey("PolicyLookup", addrVal(p))));
    for (const h of a.signerLookupHashes ?? [])
      add(
        `${tag}:SignerLookup(${h.slice(0, 8)})`,
        dataKey(a.id, enumKey("SignerLookup", nativeToScVal(Buffer.from(h, "hex"), { type: "bytes" }))),
      );
    const ruleId = a.spenderRuleId ?? 1;
    if (a.recipientGuardId)
      add(`${tag}:guard-allowlist`, dataKey(a.recipientGuardId, enumKey("AccountContext", addrVal(a.id), u32Val(ruleId))));
    if (a.spendingLimitId)
      add(`${tag}:spending-limit-state`, dataKey(a.spendingLimitId, enumKey("AccountContext", addrVal(a.id), u32Val(ruleId))));
  }
  return entries;
}

async function check(entries) {
  const latest = await server.getLatestLedger();
  const results = [];
  for (let i = 0; i < entries.length; i += 100) {
    const batch = entries.slice(i, i + 100);
    const res = await server.getLedgerEntries(...batch.map((e) => e.key));
    const byKey = new Map(
      (res.entries ?? []).map((e) => [e.key.toXDR("base64"), e]),
    );
    for (const e of batch) {
      const found = byKey.get(e.key.toXDR("base64"));
      const liveUntil = found?.liveUntilLedgerSeq ?? null;
      const remaining = liveUntil === null ? null : liveUntil - latest.sequence;
      const status =
        remaining === null ? "MISSING/ARCHIVED"
        : remaining < criticalBelow ? "CRITICAL"
        : remaining < warnBelow ? "WARN"
        : "OK";
      results.push({ label: e.label, key: e.key, liveUntil, remaining, status });
    }
  }
  return { latestLedger: latest.sequence, results };
}

function report({ latestLedger, results }) {
  console.log(`network=${network} latestLedger=${latestLedger} warnBelow=${warnBelow} criticalBelow=${criticalBelow}`);
  for (const r of results) {
    console.log(
      `${r.status.padEnd(16)} ${r.label} liveUntil=${r.liveUntil ?? "-"} remaining=${r.remaining ?? "-"} ledgers` +
        (r.remaining !== null ? ` (~${(r.remaining / 17280).toFixed(1)}d)` : ""),
    );
  }
  const worst = results.some((r) => r.status === "MISSING/ARCHIVED" || r.status === "CRITICAL")
    ? 2
    : results.some((r) => r.status === "WARN")
      ? 1
      : 0;
  return worst;
}

async function extend(entriesToExtend) {
  if (network === "mainnet" && process.env.HR_MAINNET_CONFIRM !== "extend-mainnet") {
    throw new Error("mainnet extend requires HR_MAINNET_CONFIRM=extend-mainnet");
  }
  const secret = process.env.KEEPER_SECRET;
  if (!secret) throw new Error("KEEPER_SECRET env required for --extend (never pass as CLI arg)");
  const keeper = Keypair.fromSecret(secret);
  console.log(`keeper=${keeper.publicKey()} extending ${entriesToExtend.length} entries to ${extendTo} ledgers`);
  for (let i = 0; i < entriesToExtend.length; i += 40) {
    const batch = entriesToExtend.slice(i, i + 40);
    const account = await server.getAccount(keeper.publicKey());
    const sorobanData = new SorobanDataBuilder()
      .setReadOnly(batch.map((e) => e.key))
      .build();
    let tx = new TransactionBuilder(account, { fee: "1000000", networkPassphrase: passphrase })
      .addOperation(Operation.extendFootprintTtl({ extendTo }))
      .setSorobanData(sorobanData)
      .setTimeout(180)
      .build();
    tx = await server.prepareTransaction(tx);
    tx.sign(keeper);
    const hash = Buffer.from(tx.hash()).toString("hex");
    const sent = await server.sendTransaction(tx);
    let final = null;
    for (let j = 0; j < 30; j++) {
      await new Promise((r) => setTimeout(r, 2000));
      const got = await server.getTransaction(hash).catch(() => null);
      if (got && got.status !== "NOT_FOUND") { final = got; break; }
    }
    console.log(`extend batch ${i / 40 + 1}: hash=${hash} send=${sent.status} final=${final?.status ?? "NOT_FOUND"} entries=${batch.map((e) => e.label).join(",")}`);
    if (final?.status !== "SUCCESS") throw new Error(`extend batch failed: ${hash}`);
  }
}

const entries = collectEntries();
if (entries.length === 0) throw new Error("manifest produced zero entries");
let checked = await check(entries);
let code = report(checked);
if (doExtend) {
  const missing = checked.results.filter((r) => r.remaining === null);
  if (missing.length) {
    console.error(
      `REFUSING to extend: ${missing.length} entr(ies) missing/archived — extension cannot restore; ` +
        `restore first (stellar contract restore / RestoreFootprint), then re-run. Labels: ${missing.map((m) => m.label).join(", ")}`,
    );
    process.exit(2);
  }
  const due = checked.results.filter((r) => r.remaining < warnBelow);
  if (due.length === 0) console.log("nothing below warning threshold; no extension needed");
  else await extend(due);
  checked = await check(entries);
  code = report(checked);
}
process.exit(code);
