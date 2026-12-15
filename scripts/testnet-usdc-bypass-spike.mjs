#!/usr/bin/env node
/**
 * HouseRules gate sprint B: testnet USDC funding + bypass hash proofs.
 * TESTNET ONLY. Fresh script; deploys guard/spending/account from
 * already-uploaded WASM hashes with testnet USDC SAC as ruled token.
 * Owner/spender = Delegated G signers, OZ stellar-accounts 0.8.0
 * preimage-v1 manual signing (proven in the XLM spike).
 * Throwaway keys: scripts/.usdc-bypass-keys.json (0600, never printed).
 * Public evidence: scripts/usdc-bypass-result.json
 * Requires @stellar/stellar-sdk 17.4.0.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as S from "@stellar/stellar-sdk";
const { Address, Asset, Keypair, MuxedAccount, Networks, Operation,
        TransactionBuilder, buildAuthorizationEntryPreimage, hash,
        nativeToScVal, rpc, scValToNative, xdr } = S;

const PASSPHRASE = Networks.TESTNET;
if (!PASSPHRASE.includes("Test SDF Network")) throw new Error("not testnet");
const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON = "https://horizon-testnet.stellar.org";
const FRIENDBOT = "https://friendbot.stellar.org";
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC_ASSET = new Asset("USDC", USDC_ISSUER);
const TOKEN = USDC_ASSET.contractId(PASSPHRASE);
const EXPECTED_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
if (TOKEN !== EXPECTED_SAC) throw new Error(`USDC SAC mismatch ${TOKEN}`);
const XLM_SAC = Asset.native().contractId(PASSPHRASE);
const WASM = {
  recipient_guard: "bea24b95d9dd947d873abe2c7768d42f716a31794e68fd02eb080ea4cbc80853",
  spending_limit_policy: "e0c1bc1d1b9bcce962d32b845644f6b9e5bab4d818beea083487c74c7e475da7",
  smart_account: "f433bcddac259064a0af1288ebb12cbbc87c07eaeb5a4dcc9796f58c6a466cf3",
};
const CAP = 50_000_000n;        // 5 USDC (7dp)
const PERIOD = 17280, VALID = 17280 * 7;
const FUND_USDC = 100_000_000n; // 10 USDC
const FUND_XLM = 20_000_000n;   // 2 XLM (second-token bait)
const PAY = 10_000_000n;        // 1 USDC
const SMALL = 1_000_000n;       // 0.1 USDC
const AUTH_EXPIRY = 12, INCLUSION = 100_000;

const here = dirname(fileURLToPath(import.meta.url));
const KEYS_PATH = join(here, ".usdc-bypass-keys.json");
const RESULT_PATH = join(here, "usdc-bypass-result.json");
const server = new rpc.Server(RPC_URL);
const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const result = { network: "testnet", rpc: RPC_URL, horizon: HORIZON,
  token: TOKEN, tokenLabel: "testnet USDC SAC", usdcIssuer: USDC_ISSUER,
  xlmSac: XLM_SAC, wasmHashes: WASM, capStroops: CAP.toString(),
  periodLedgers: PERIOD, startedAt: new Date().toISOString(),
  accounts: {}, contracts: {}, steps: [], blockers: [] };
const save = () => writeFileSync(RESULT_PATH, JSON.stringify(result, null, 2) + "\n");
function record(step) { result.steps.push(step); save();
  log(step.name, step.status ?? "", step.hash ?? "", step.feeChargedStroops ?? ""); return step; }

// keys (fresh each run unless reuse=true set locally)
let keys;
if (existsSync(KEYS_PATH) && JSON.parse(readFileSync(KEYS_PATH, "utf8")).reuse === true) {
  const raw = JSON.parse(readFileSync(KEYS_PATH, "utf8"));
  keys = Object.fromEntries(Object.entries(raw.keys).map(([k, v]) => [k, Keypair.fromSecret(v)]));
  log("reusing local throwaway keys");
} else {
  keys = {};
  for (const n of ["deployer", "owner", "spender", "approvedSeller", "unapprovedSeller"])
    keys[n] = Keypair.random();
  writeFileSync(KEYS_PATH, JSON.stringify({ warning: "Throwaway TESTNET keys. Never fund on mainnet.",
    reuse: false, keys: Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, v.secret()])) },
    null, 2) + "\n", { mode: 0o600 });
  chmodSync(KEYS_PATH, 0o600);
}
for (const [n, kp] of Object.entries(keys)) result.accounts[n] = kp.publicKey();
save();

async function friendbot(kp, label) {
  const res = await fetch(`${FRIENDBOT}/?addr=${encodeURIComponent(kp.publicKey())}`);
  const body = await res.text();
  if (!res.ok && !body.includes("createAccountAlreadyExist"))
    throw new Error(`friendbot ${label}: HTTP ${res.status} ${body.slice(0, 160)}`);
  log("funded", label);
}

// ---- classic (Horizon) helpers
async function horizonTx(tx, label) {
  const res = await fetch(`${HORIZON}/transactions`, { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ tx: tx.toXDR() }) });
  const body = await res.json();
  if (!res.ok) throw new Error(`${label}: Horizon ${res.status} ${JSON.stringify(body.extras ?? body).slice(0, 400)}`);
  return { hash: body.hash, status: body.successful ? "SUCCESS" : "FAILED",
    ledger: body.ledger, feeChargedStroops: String(body.fee_charged),
    explorer: `https://stellar.expert/explorer/testnet/tx/${body.hash}` };
}
async function classicOp(sourceKp, op, label) {
  const acct = await server.getAccount(sourceKp.publicKey());
  const tx = new TransactionBuilder(acct, { fee: "10000", networkPassphrase: PASSPHRASE })
    .addOperation(op).setTimeout(180).build();
  tx.sign(sourceKp);
  return horizonTx(tx, label);
}
async function horizonAccount(addr) {
  const r = await fetch(`${HORIZON}/accounts/${addr}`);
  if (!r.ok) throw new Error(`Horizon account ${addr}: ${r.status}`);
  return r.json();
}
const usdcBalanceClassic = async (addr) => {
  const a = await horizonAccount(addr);
  const b = a.balances.find((x) => x.asset_code === "USDC" && x.asset_issuer === USDC_ISSUER);
  return b ? b.balance : null;
};

// ---- Soroban plumbing (adapted from proven XLM spike approach)
async function buildTx(op, sorobanData, fee) {
  const source = await server.getAccount(keys.deployer.publicKey());
  return new TransactionBuilder(source, { fee: String(fee), networkPassphrase: PASSPHRASE,
    ...(sorobanData ? { sorobanData } : {}) }).addOperation(op).setTimeout(180).build();
}
async function simulate(op) {
  const tx = await buildTx(op, undefined, INCLUSION);
  return { tx, sim: await server.simulateTransaction(tx) };
}
const simError = (sim) => rpc.Api.isSimulationError(sim) ? sim.error : null;
const codesFromText = (t) => !t ? [] :
  [...String(t).matchAll(/Error\(Contract, #(\d+)\)/g)].map((m) => Number(m[1]));
function diagnosticCodes(events) {
  const codes = new Set(), seen = new Set();
  const walk = (v) => { if (!v || typeof v !== "object" || seen.has(v)) return; seen.add(v);
    if (v.type === "scvError" && v.error?.type === "sceContract") codes.add(v.error.contractCode);
    for (const val of Object.values(v)) Array.isArray(val) ? val.forEach(walk) : walk(val); };
  for (const ev of events ?? []) walk(ev);
  return [...codes];
}
async function submitRaw(tx, label) {
  tx.sign(keys.deployer);
  const hashHex = Buffer.from(tx.hash()).toString("hex");
  const send = await server.sendTransaction(tx);
  if (send.status === "ERROR") return { hash: hashHex, status: "REJECTED_NOT_INCLUDED",
    sendError: send.errorResult?.result?.type ?? "unknown",
    explorer: `https://stellar.expert/explorer/testnet/tx/${hashHex}` };
  log(label, "submitted", hashHex, send.status);
  const deadline = Date.now() + 120_000;
  for (;;) {
    const got = await server.getTransaction(hashHex);
    if (got.status === "SUCCESS" || got.status === "FAILED")
      return { hash: hashHex, status: got.status, ledger: got.ledger,
        feeChargedStroops: got.resultXdr.feeCharged.toString(),
        returnValue: got.returnValue ? scValToNative(got.returnValue) : undefined,
        errorCodes: diagnosticCodes(got.diagnosticEventsXdr),
        explorer: `https://stellar.expert/explorer/testnet/tx/${hashHex}` };
    if (Date.now() > deadline) throw new Error(`${label}: ${hashHex} not found 120s`);
    await sleep(2000);
  }
}
async function submit(tx, label) {
  const r = await submitRaw(tx, label);
  if (r.status === "REJECTED_NOT_INCLUDED") throw new Error(`${label}: rejected (${r.sendError}) ${r.hash}`);
  return r;
}
const rebuildInvoke = (op, auth) => { const fn = op.body.value.hostFunction.value;
  return Operation.invokeContractFunction({ contract: Address.fromScAddress(fn.contractAddress).toString(),
    function: fn.functionName.toString(), args: fn.args, auth }); };
async function invokeOk(op, label, rebuildWithAuth) {
  const { sim } = await simulate(op);
  const err = simError(sim); if (err) throw new Error(`${label}: sim failed: ${err}`);
  const data = sim.transactionData.build();
  const fee = INCLUSION + Number(data.resourceFee.toString());
  let finalOp = op;
  if (sim.result?.auth?.length) {
    if (rebuildWithAuth) finalOp = rebuildWithAuth(sim.result.auth);
    else if (op.body.value.hostFunction.type === "hostFunctionTypeInvokeContract")
      finalOp = rebuildInvoke(op, sim.result.auth);
  }
  return submit(await buildTx(finalOp, data, fee), label);
}
async function readCallRaw(contract, fnName, args) {
  const op = Operation.invokeContractFunction({ contract, function: fnName, args, auth: [] });
  const { sim } = await simulate(op);
  const err = simError(sim); if (err) throw new Error(`read ${fnName}: ${err}`);
  return sim.result.retval;
}
const readCall = async (...a) => scValToNative(await readCallRaw(...a));
const addrVal = (a) => new Address(a).toScVal();
const i128Val = (n) => nativeToScVal(n, { type: "i128" });
const u32Val = (n) => nativeToScVal(n, { type: "u32" });
const delegatedVal = (g) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Delegated"), addrVal(g)]);
const recipientVal = (g, muxedId = null) => xdr.ScVal.scvMap([
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("address"), val: addrVal(g) }),
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("muxed_id"),
    val: muxedId === null ? xdr.ScVal.scvVoid() : nativeToScVal(BigInt(muxedId), { type: "u64" }) })]);

let SMART = null;
async function balances() {
  const bal = async (tok, a) => BigInt(await readCall(tok, "balance", [addrVal(a)])).toString();
  return { smartUsdc: await bal(TOKEN, SMART),
    approvedUsdc: await bal(TOKEN, keys.approvedSeller.publicKey()),
    unapprovedUsdc: await bal(TOKEN, keys.unapprovedSeller.publicKey()),
    smartXlm: await bal(XLM_SAC, SMART) };
}

// ---- OZ preimage-v1 signing
const wrapCreds = (type, ac) => type === "sorobanCredentialsAddressV2"
  ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(ac)
  : xdr.SorobanCredentials.sorobanCredentialsAddress(ac);
const credParts = (entry) => { const c = entry.credentials;
  return { type: c.type, ac: c.type === "sorobanCredentialsAddressV2" ? c.addressV2 : c.address }; };

async function signSmartAuth(entry, smartAccount, ruleId, signerKp, expiryLedgers = AUTH_EXPIRY) {
  const { sequence } = await server.getLatestLedger();
  const expiration = sequence + expiryLedgers;
  const { type, ac } = credParts(xdr.SorobanAuthorizationEntry.fromXdr(entry.toXdr()));
  const mk = (signature) => new xdr.SorobanAuthorizationEntry({
    credentials: wrapCreds(type, new xdr.SorobanAddressCredentials({
      address: ac.address, nonce: ac.nonce, signatureExpirationLedger: expiration, signature })),
    rootInvocation: entry.rootInvocation });
  const signaturePayload = hash(buildAuthorizationEntryPreimage(mk(xdr.ScVal.scvVoid()), expiration, PASSPHRASE).toXdr());
  const preimage = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("account"), val: addrVal(smartAccount) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("context_rule_ids"),
      val: xdr.ScVal.scvVec([xdr.ScVal.scvU32(ruleId)]) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature_payload"),
      val: xdr.ScVal.scvBytes(signaturePayload) })]);
  const authPayload = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("context_rule_ids"),
      val: xdr.ScVal.scvVec([xdr.ScVal.scvU32(ruleId)]) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signers"),
      val: xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: delegatedVal(signerKp.publicKey()),
        val: xdr.ScVal.scvBytes(Buffer.alloc(0)) })]) })]);
  const nonce = BigInt("0x" + randomBytes(8).toString("hex")) - (1n << 63n);
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({ contractAddress: Address.fromString(smartAccount).toScAddress(),
        functionName: "__check_auth", args: [preimage] })), subInvocations: [] });
  const preXdr = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({ networkId: hash(Buffer.from(PASSPHRASE)),
      nonce, signatureExpirationLedger: expiration, invocation }));
  const signature = signerKp.sign(hash(preXdr.toXdr()));
  const nested = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({ address: Address.fromString(signerKp.publicKey()).toScAddress(),
        nonce, signatureExpirationLedger: expiration,
        signature: xdr.ScVal.scvVec([xdr.ScVal.scvMap([
          new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("public_key"), val: xdr.ScVal.scvBytes(signerKp.rawPublicKey()) }),
          new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature"), val: xdr.ScVal.scvBytes(signature) })])]) })),
    rootInvocation: invocation });
  return { entries: [mk(authPayload), nested], expiration };
}

async function signGAuth(entry, signerKp) { // standard G-account auth entry
  const { sequence } = await server.getLatestLedger();
  const expiration = sequence + AUTH_EXPIRY;
  const { ac } = credParts(xdr.SorobanAuthorizationEntry.fromXdr(entry.toXdr()));
  const unsigned = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({ address: ac.address, nonce: ac.nonce,
        signatureExpirationLedger: expiration, signature: xdr.ScVal.scvVoid() })),
    rootInvocation: entry.rootInvocation });
  const payload = hash(buildAuthorizationEntryPreimage(unsigned, expiration, PASSPHRASE).toXdr());
  const signature = signerKp.sign(payload);
  return [new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({ address: ac.address, nonce: ac.nonce,
        signatureExpirationLedger: expiration,
        signature: xdr.ScVal.scvVec([xdr.ScVal.scvMap([
          new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("public_key"), val: xdr.ScVal.scvBytes(signerKp.rawPublicKey()) }),
          new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature"), val: xdr.ScVal.scvBytes(signature) })])]) })),
    rootInvocation: entry.rootInvocation })];
}

function manualAuthEntry(contract, fnName, args, credentialAddress, v2 = true) {
  const nonce = BigInt("0x" + randomBytes(8).toString("hex")) - (1n << 63n);
  const ac = new xdr.SorobanAddressCredentials({
    address: Address.fromString(credentialAddress).toScAddress(), nonce,
    signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid() });
  return new xdr.SorobanAuthorizationEntry({
    credentials: v2 ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(ac)
                    : xdr.SorobanCredentials.sorobanCredentialsAddress(ac),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: Address.fromString(contract).toScAddress(),
          functionName: fnName, args })), subInvocations: [] }) });
}

function mergeData(datas) {
  const rw = new Map(), ro = new Map();
  let instructions = 0, disk = 0, write = 0, fee = 0n;
  for (const d of datas) { const r = d.resources;
    instructions = Math.max(instructions, r.instructions);
    disk = Math.max(disk, r.diskReadBytes); write = Math.max(write, r.writeBytes);
    fee += BigInt(d.resourceFee.toString());
    for (const k of r.footprint.readWrite) rw.set(k.toXdr("base64"), k);
    for (const k of r.footprint.readOnly) ro.set(k.toXdr("base64"), k); }
  for (const k of rw.keys()) ro.delete(k);
  return new xdr.SorobanTransactionData({ ext: datas[0].ext ?? xdr.SorobanTransactionDataExt.v0(),
    resources: new xdr.SorobanResources({ footprint: new xdr.LedgerFootprint({
      readOnly: [...ro.values()], readWrite: [...rw.values()] }),
      instructions: Math.min(instructions * 2 + 5_000_000, 400_000_000),
      diskReadBytes: disk * 2 + 100_000, writeBytes: write * 2 + 100_000 }),
    resourceFee: fee * 3n + 1_000_000n });
}

const cachedFootprints = [];
/** Invoke authorized by smart account (mode smart) or a G signer (mode g).
 *  Policy-refused calls are submitted anyway -> FAILED, fee charged. */
async function authInvoke({ contract, fnName, args, ruleId, signerKp, label,
                            footprintSimOps = [], mode = "smart" }) {
  const credAddr = mode === "smart" ? SMART : signerKp.publicKey();
  const op = Operation.invokeContractFunction({ contract, function: fnName, args, auth: [] });
  const { sim } = await simulate(op);
  const datas = []; let template = null;
  if (!simError(sim)) { datas.push(sim.transactionData.build());
    template = (sim.result.auth ?? []).find((e) => {
      if (e.credentials.type !== "sorobanCredentialsAddress" &&
          e.credentials.type !== "sorobanCredentialsAddressV2") return false;
      return Address.fromScAddress(credParts(e).ac.address).toString() === credAddr; }) ?? null;
  } else log(label, "record sim error:", String(simError(sim)).slice(0, 220));
  if (!template) template = manualAuthEntry(contract, fnName, args, credAddr, mode === "smart");
  for (const simOp of footprintSimOps) {
    const { sim: s2 } = await simulate(simOp);
    if (simError(s2)) { log(label, "footprint op refused, skip:", String(simError(s2)).slice(0, 120)); continue; }
    datas.push(s2.transactionData.build()); }
  const authEntries = mode === "smart"
    ? (await signSmartAuth(template, SMART, ruleId, signerKp)).entries
    : await signGAuth(template, signerKp);
  const signedOp = Operation.invokeContractFunction({ contract, function: fnName, args, auth: authEntries });
  const { sim: resim } = await simulate(signedOp);
  const err = simError(resim); let data;
  if (!err) { data = resim.transactionData.build(); cachedFootprints.push(data); }
  else { log(label, "enforcing resim refused:", String(err).slice(0, 220));
    if (resim.transactionData) try { datas.push(resim.transactionData.build()); } catch {}
    datas.push(...cachedFootprints);
    if (!datas.length) throw new Error(`${label}: no footprint source`);
    data = mergeData(datas); }
  const fee = INCLUSION + Number(data.resourceFee.toString());
  const submitted = await submit(await buildTx(signedOp, data, fee), label);
  return { ...submitted, simulationError: err ? String(err).slice(0, 400) : null,
    simulationErrorCodes: [...new Set([...codesFromText(err),
      ...diagnosticCodes(resim.events ?? [])])] };
}
const strip = (r) => { const { returnValue, ...rest } = r; return rest; };
const readOp = (contract, fnName, args) =>
  Operation.invokeContractFunction({ contract, function: fnName, args, auth: [] });

async function main() {
  const health = await server.getHealth();
  result.latestLedgerAtStart = health.latestLedger;
  log("RPC latest ledger", health.latestLedger, "USDC SAC verified", TOKEN);
  // Horizon liquidity evidence (path quote + order book top)
  const quote = await (await fetch(`${HORIZON}/paths/strict-send?source_asset_type=native&source_amount=20&destination_assets=USDC:${USDC_ISSUER}`)).json();
  result.liquidityQuote = quote._embedded?.records?.[0] ?? null;
  log("path quote 20 XLM ->", result.liquidityQuote?.destination_amount, "USDC");
  save();

  for (const [label, kp] of Object.entries(keys)) await friendbot(kp, label);

  // Trustlines: deployer (buyer), both sellers (so refusal = policy, not trustline)
  for (const name of ["deployer", "approvedSeller", "unapprovedSeller"]) {
    const r = await classicOp(keys[name],
      Operation.changeTrust({ asset: USDC_ASSET }), `trustline ${name}`);
    record({ name: `trustline_${name}`, ...r });
  }
  // Acquire USDC: path payment strict send 20 XLM -> USDC (SDEX/AMM), destMin 10
  const swap = await classicOp(keys.deployer, Operation.pathPaymentStrictSend({
    sendAsset: Asset.native(), sendAmount: "20", destination: keys.deployer.publicKey(),
    destAsset: USDC_ASSET, destMin: "10", path: [] }), "swap XLM->USDC");
  record({ name: "acquire_usdc_path_payment", ...swap, sendAmountXlm: "20",
    destMinUsdc: "10", deployerUsdcAfter: await usdcBalanceClassic(keys.deployer.publicKey()) });

  // Deploy guard + spending from existing WASM hashes (no upload)
  const deployed = {};
  for (const name of ["recipient_guard", "spending_limit_policy"]) {
    const salt = randomBytes(32);
    const make = (auth) => Operation.createCustomContract({
      address: Address.fromString(keys.deployer.publicKey()),
      wasmHash: Buffer.from(WASM[name], "hex"), salt, auth });
    const dep = await invokeOk(make([]), `deploy ${name}`, make);
    deployed[name] = String(dep.returnValue); result.contracts[name] = deployed[name];
    record({ name: `deploy_${name}`, ...strip(dep), contractId: deployed[name], wasmSha256: WASM[name] });
  }
  const acctSalt = randomBytes(32);
  const makeAcct = (auth) => Operation.createCustomContract({
    address: Address.fromString(keys.deployer.publicKey()),
    wasmHash: Buffer.from(WASM.smart_account, "hex"), salt: acctSalt, auth,
    constructorArgs: [delegatedVal(keys.owner.publicKey()), delegatedVal(keys.spender.publicKey()),
      addrVal(TOKEN), addrVal(deployed.spending_limit_policy), addrVal(deployed.recipient_guard),
      i128Val(CAP), u32Val(PERIOD), u32Val(VALID),
      xdr.ScVal.scvVec([recipientVal(keys.approvedSeller.publicKey())])] });
  const depAcct = await invokeOk(makeAcct([]), "deploy smart_account", makeAcct);
  SMART = String(depAcct.returnValue); result.contracts.smart_account = SMART;
  record({ name: "deploy_smart_account_usdc", ...strip(depAcct), contractId: SMART, wasmSha256: WASM.smart_account });
  const config = await readCall(SMART, "get_config", []);
  result.config = JSON.parse(JSON.stringify(config, (k, v) =>
    typeof v === "bigint" ? v.toString() : v instanceof Address ? v.toString() : v));
  const ownerRule = Number(config.owner_rule_id), spenderRule = Number(config.spender_rule_id);
  log("rules owner/spender", ownerRule, spenderRule); save();

  // Fund smart: 10 USDC + 2 XLM (second-token bait), deployer source auth
  const fund = await invokeOk(readOp(TOKEN, "transfer",
    [addrVal(keys.deployer.publicKey()), addrVal(SMART), i128Val(FUND_USDC)]), "fund USDC");
  record({ name: "fund_smart_usdc", ...strip(fund), amountStroops: FUND_USDC.toString(), balancesAfter: await balances() });
  const fundX = await invokeOk(readOp(XLM_SAC, "transfer",
    [addrVal(keys.deployer.publicKey()), addrVal(SMART), i128Val(FUND_XLM)]), "fund XLM");
  record({ name: "fund_smart_xlm_second_token_bait", ...strip(fundX), amountStroops: FUND_XLM.toString(), balancesAfter: await balances() });

  const guardId = deployed.recipient_guard, spendId = deployed.spending_limit_policy;
  const footprintOps = () => [
    readOp(guardId, "get_recipients", [addrVal(SMART), u32Val(spenderRule)]),
    readOp(spendId, "get_spending_limit_data", [u32Val(spenderRule), addrVal(SMART)]),
    readOp(SMART, "get_context_rule", [u32Val(spenderRule)]),
    readOp(SMART, "get_context_rule", [u32Val(ownerRule)]),
    readOp(SMART, "get_signer_id", [delegatedVal(keys.spender.publicKey())]),
    readOp(SMART, "get_config", []),
    readOp(TOKEN, "balance", [addrVal(SMART)]),
    readOp(TOKEN, "balance", [addrVal(keys.approvedSeller.publicKey())]),
    readOp(TOKEN, "balance", [addrVal(keys.unapprovedSeller.publicKey())]),
    readOp(TOKEN, "allowance", [addrVal(SMART), addrVal(keys.spender.publicKey())]),
    readOp(XLM_SAC, "balance", [addrVal(SMART)]),
    readOp(TOKEN, "transfer", [addrVal(keys.deployer.publicKey()), addrVal(keys.unapprovedSeller.publicKey()), i128Val(1n)]),
    readOp(TOKEN, "transfer", [addrVal(keys.spender.publicKey()), addrVal(keys.deployer.publicKey()), i128Val(1n)]),
  ];
  const transfer = (to, amount, token = TOKEN) => ({
    contract: token, fnName: "transfer", args: [addrVal(SMART), addrVal(to), i128Val(amount)] });

  async function attempt(name, spec, note) {
    const before = await balances();
    try {
      const r = await authInvoke({ footprintSimOps: footprintOps(), label: name, ...spec });
      const after = await balances();
      record({ name, ...strip(r), note, balancesBefore: before, balancesAfter: after,
        balancesUnchanged: JSON.stringify(before) === JSON.stringify(after) });
      return r;
    } catch (e) {
      result.blockers.push({ name, error: String(e?.message ?? e).slice(0, 500) }); save();
      log("BLOCKER", name, String(e?.message ?? e).slice(0, 300));
      record({ name, status: "BLOCKED", note, error: String(e?.message ?? e).slice(0, 500),
        balancesBefore: before, balancesAfter: await balances().catch(() => null) });
      return null;
    }
  }
  const spender = { ruleId: spenderRule, signerKp: keys.spender };

  // Core USDC trio
  await attempt("pay_unapproved_seller_usdc",
    { ...transfer(keys.unapprovedSeller.publicKey(), PAY), ...spender }, "expect FAILED 4108");
  const okPay = await attempt("pay_approved_seller_usdc",
    { ...transfer(keys.approvedSeller.publicKey(), PAY), ...spender }, "expect SUCCESS");
  if (!okPay || okPay.status !== "SUCCESS") throw new Error("approved USDC payment did not succeed; aborting bypass suite");
  await attempt("pay_over_cap_usdc",
    { ...transfer(keys.approvedSeller.publicKey(), CAP), ...spender }, "1 spent of 5 cap, +5 expect FAILED 3221");

  // Bypass suite
  const { sequence: seqNow } = await server.getLatestLedger();
  await attempt("bypass_approve", { contract: TOKEN, fnName: "approve",
    args: [addrVal(SMART), addrVal(keys.spender.publicKey()), i128Val(CAP), u32Val(seqNow + 10000)], ...spender },
    "spender tries approve(smart->spender) expect FAILED non-transfer");
  await attempt("bypass_transfer_from_no_allowance", { contract: TOKEN, fnName: "transfer_from",
    args: [addrVal(keys.spender.publicKey()), addrVal(SMART), addrVal(keys.unapprovedSeller.publicKey()), i128Val(SMALL)],
    signerKp: keys.spender, mode: "g" }, "spender G auth, no allowance exists, expect FAILED");
  await attempt("bypass_burn", { contract: TOKEN, fnName: "burn",
    args: [addrVal(SMART), i128Val(SMALL)], ...spender }, "expect FAILED non-transfer");
  await attempt("bypass_second_token_xlm",
    { ...transfer(keys.approvedSeller.publicKey(), SMALL, XLM_SAC), ...spender },
    "XLM SAC transfer to approved seller, rule is CallContract(USDC), expect FAILED");
  const muxed = new MuxedAccount(new S.Account(keys.approvedSeller.publicKey(), "0"), "12345").accountId();
  result.muxedApprovedSeller = muxed; save();
  await attempt("bypass_muxed_mismatch",
    { ...transfer(muxed, SMALL), ...spender },
    "approved G plain entry, payment to muxed id 12345, expect FAILED 4108");
  await attempt("bypass_zero_amount",
    { ...transfer(keys.approvedSeller.publicKey(), 0n), ...spender }, "expect FAILED 4107");
  await attempt("bypass_spender_selects_owner_rule",
    { ...transfer(keys.approvedSeller.publicKey(), SMALL), ruleId: ownerRule, signerKp: keys.spender },
    "spender signer + owner rule id, expect FAILED");
  await attempt("bypass_spender_add_seller", { contract: guardId, fnName: "add_recipient",
    args: [addrVal(SMART), u32Val(spenderRule), recipientVal(keys.unapprovedSeller.publicKey())], ...spender },
    "spender tries add unapproved seller, expect FAILED");
  await attempt("bypass_spender_add_signer", { contract: SMART, fnName: "add_signer",
    args: [u32Val(spenderRule), delegatedVal(keys.unapprovedSeller.publicKey())], ...spender },
    "spender tries add accomplice signer to spender rule, expect FAILED");
  let policyId = null;
  try { policyId = Number(await readCall(SMART, "get_policy_id", [addrVal(guardId)])); } catch (e) { log("get_policy_id", e.message); }
  if (policyId !== null) await attempt("bypass_spender_remove_policy",
    { contract: SMART, fnName: "remove_policy", args: [u32Val(spenderRule), u32Val(policyId)], ...spender },
    "spender tries remove recipient_guard policy, expect FAILED");
  else result.blockers.push({ name: "bypass_spender_remove_policy", error: "get_policy_id failed" });
  await attempt("bypass_spender_weaker_rule", { contract: SMART, fnName: "add_context_rule",
    args: [xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Default")]), xdr.ScVal.scvString("weak"),
      xdr.ScVal.scvVoid(), xdr.ScVal.scvVec([delegatedVal(keys.spender.publicKey())]),
      xdr.ScVal.scvMap([])], ...spender },
    "spender tries create Default rule for self, expect FAILED");
  try {
    const ruleVal = await readCallRaw(SMART, "get_context_rule", [u32Val(spenderRule)]);
    await attempt("bypass_spender_raise_cap", { contract: spendId, fnName: "set_spending_limit",
      args: [i128Val(1_000_000_000n), ruleVal, addrVal(SMART)], ...spender },
      "spender tries raise cap to 100 USDC, expect FAILED");
  } catch (e) { result.blockers.push({ name: "bypass_spender_raise_cap", error: String(e.message).slice(0, 300) }); save(); }

  // Expired auth replay: sign approved payment, wait past auth expiry, submit.
  try {
    const before = await balances();
    const args = [addrVal(SMART), addrVal(keys.approvedSeller.publicKey()), i128Val(SMALL)];
    const op = readOp(TOKEN, "transfer", args);
    const { sim } = await simulate(op);
    if (simError(sim)) throw new Error(`expired-replay record sim: ${simError(sim)}`);
    const template = (sim.result.auth ?? []).find((e) =>
      Address.fromScAddress(credParts(e).ac.address).toString() === SMART);
    const { entries, expiration } = await signSmartAuth(template, SMART, spenderRule, keys.spender, 4);
    const signedOp = Operation.invokeContractFunction({ contract: TOKEN, function: "transfer", args, auth: entries });
    const { sim: resim } = await simulate(signedOp);
    if (simError(resim)) throw new Error(`expired-replay enforcing sim refused pre-expiry: ${simError(resim)}`);
    const data = resim.transactionData.build();
    const tx = await buildTx(signedOp, data, INCLUSION + Number(data.resourceFee.toString()));
    log("expired replay: auth expiration ledger", expiration, "waiting past it");
    for (;;) { const { sequence } = await server.getLatestLedger();
      if (sequence > expiration + 1) break; await sleep(3000); }
    const r = await submitRaw(tx, "expired auth replay");
    record({ name: "bypass_expired_auth_replay", ...strip(r),
      note: `auth expiration ledger ${expiration}; submitted after expiry. ` +
        (r.status === "REJECTED_NOT_INCLUDED" ? "Network rejected pre-inclusion: no fee, no ledger inclusion (honest outcome for expired auth)."
                                             : "Included with outcome above."),
      balancesBefore: before, balancesAfter: await balances() });
  } catch (e) {
    result.blockers.push({ name: "bypass_expired_auth_replay", error: String(e?.message ?? e).slice(0, 500) }); save();
    record({ name: "bypass_expired_auth_replay", status: "BLOCKED", error: String(e?.message ?? e).slice(0, 500) });
  }

  // Final state: allowlist unchanged? cap data, final approved payment still works
  try { result.finalRecipients = JSON.parse(JSON.stringify(
    await readCall(guardId, "get_recipients", [addrVal(SMART), u32Val(spenderRule)]),
    (k, v) => typeof v === "bigint" ? v.toString() : v instanceof Address ? v.toString() : v)); } catch (e) { log(e.message); }
  await attempt("final_approved_payment_usdc",
    { ...transfer(keys.approvedSeller.publicKey(), SMALL), ...spender },
    "expect SUCCESS: rules intact after bypass suite");

  // Horizon verification of every included hash
  for (const step of result.steps) {
    if (!step.hash || step.status === "REJECTED_NOT_INCLUDED" || step.status === "BLOCKED") {
      if (step.hash) { const r = await fetch(`${HORIZON}/transactions/${step.hash}`);
        step.horizonStatus = r.status; step.horizonVerified = r.status === 404; }
      continue; }
    const r = await fetch(`${HORIZON}/transactions/${step.hash}`);
    if (!r.ok) { step.horizonVerified = false; step.horizonStatus = r.status; continue; }
    const b = await r.json();
    step.horizonVerified = b.successful === (step.status === "SUCCESS") &&
      String(b.fee_charged) === String(step.feeChargedStroops) && b.ledger === step.ledger;
    step.horizonSuccessful = b.successful; step.horizonFeeCharged = String(b.fee_charged);
  }
  result.finishedAt = new Date().toISOString(); save();
  log("DONE", RESULT_PATH);
}
main().catch((e) => { result.error = String(e?.stack ?? e); save();
  console.error("FAILED:", e); process.exit(1); });
