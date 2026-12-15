#!/usr/bin/env node
/**
 * HouseRules testnet spike (handoff §7A policy-spike evidence).
 *
 * TESTNET ONLY. Deploys recipient_guard + spending_limit_policy +
 * smart_account (owner/spender as Delegated G-account signers — passkey
 * enrolment is UNVERIFIED and out of scope here), funds the account with
 * native XLM via its SAC, then executes:
 *   1. unapproved-seller payment  -> submitted FAILED tx (fee charged)
 *   2. approved-seller payment    -> SUCCESS
 *   3. over-cap payment           -> submitted FAILED tx (fee charged)
 *   4. pause (owner remove_signer) then approved payment -> FAILED
 *   5. revoke (owner remove_context_rule) then payment  -> FAILED
 *
 * Signing follows OpenZeppelin stellar-accounts 0.8.0 ("preimage-v1",
 * as implemented by smart-account-kit 0.11.1):
 *   signature_payload = sha256(HashIdPreimageSorobanAuthorization[V2])
 *   preimage = AuthDigestPreimage { account, context_rule_ids,
 *                                   signature_payload }
 *   AuthPayload { context_rule_ids, signers: { Delegated(G): "" } }
 *   plus a nested auth entry for the Delegated signer authorizing
 *   smart_account.__check_auth(preimage) via require_auth_for_args.
 *
 * Submitted failures: a policy panic inside __check_auth is an execution
 * failure, so the tx is included, fee charged, balances unchanged. To
 * submit a tx simulation rejects, we reuse/merge footprints from
 * succeeding simulations of the same call shape and rebuild + re-sign
 * the auth entries for the exact invocation. (Simulation error
 * responses are also inspected for a usable footprint first.)
 *
 * Throwaway keys are generated locally and written to
 * scripts/.spike-keys.json (gitignored, mode 0600). Secrets are never
 * printed. Public evidence lands in scripts/spike-result.json.
 *
 * Usage:  node scripts/testnet-spike.mjs
 * Requires @stellar/stellar-sdk 17.4.0 (scripts/package.json), or set
 * STELLAR_SDK_PATH to an installed copy. WASMs must exist in
 * target/wasm32v1-none/release/ (see README build steps).
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

let S;
try {
  S = await import("@stellar/stellar-sdk");
} catch {
  const candidates = [
    process.env.STELLAR_SDK_PATH,
    // Sibling app workspace in the HouseRules build tree (spike convenience).
    resolve(dirname(fileURLToPath(import.meta.url)),
      "../../houserules-app-work/node_modules/@stellar/stellar-sdk/lib/esm/index.js"),
  ].filter(Boolean);
  let lastErr;
  for (const c of candidates) {
    try { S = await import(pathToFileURL(c).href); break; } catch (e) { lastErr = e; }
  }
  if (!S) throw new Error(`@stellar/stellar-sdk not found; run npm install in scripts/ (${lastErr})`);
}
const { Address, Asset, Keypair, Networks, Operation, TransactionBuilder,
        buildAuthorizationEntryPreimage, hash, nativeToScVal, rpc,
        scValToNative, xdr } = S;

// ---------------------------------------------------------------- config
const PASSPHRASE = Networks.TESTNET;
if (!PASSPHRASE.includes("Test SDF Network")) throw new Error("Refusing: not testnet passphrase");
const RPC_URL = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
const FRIENDBOT = "https://friendbot.stellar.org";
const TOKEN = Asset.native().contractId(PASSPHRASE); // native XLM SAC
const CAP = 50_000_000n;          // 5 XLM rolling cap (stroops, 7dp)
const PERIOD_LEDGERS = 17_280;    // ~1 day
const VALID_FOR_LEDGERS = 17_280 * 7;
const FUND_AMOUNT = 100_000_000n; // 10 XLM into the smart account
const PAY_OK = 10_000_000n;       // 1 XLM approved payment
const PAY_OVER = 50_000_000n;     // +5 XLM would exceed the 5 XLM cap
const AUTH_EXPIRY_LEDGERS = 12;   // handoff: auth expiry ~12 ledgers or less
const INCLUSION_FEE = 100_000;    // stroops, generous for testnet

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const KEYS_PATH = join(here, ".spike-keys.json");
const RESULT_PATH = join(here, "spike-result.json");
const WASMS = {
  recipient_guard: join(root, "target/wasm32v1-none/release/recipient_guard.wasm"),
  spending_limit_policy: join(root, "target/wasm32v1-none/release/spending_limit_policy.wasm"),
  smart_account: join(root, "target/wasm32v1-none/release/smart_account.wasm"),
};
for (const [name, p] of Object.entries(WASMS)) {
  if (!existsSync(p)) throw new Error(`Missing WASM ${name} at ${p}; build first (README)`);
}

const server = new rpc.Server(RPC_URL);
const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- result
const result = {
  network: "testnet",
  rpc: RPC_URL,
  token: TOKEN,
  tokenLabel: "native XLM SAC (testnet USDC SAC not used: no testnet USDC funding path in spike)",
  capStroops: CAP.toString(),
  periodLedgers: PERIOD_LEDGERS,
  startedAt: new Date().toISOString(),
  accounts: {},
  contracts: {},
  steps: [],
};
function saveResult() {
  writeFileSync(RESULT_PATH, JSON.stringify(result, null, 2) + "\n");
}
function record(step) {
  result.steps.push(step);
  saveResult();
  log(step.name, step.status ?? "", step.hash ?? "", step.feeChargedStroops ?? "");
  return step;
}

// ---------------------------------------------------------------- keys
function loadOrCreateKeys() {
  if (existsSync(KEYS_PATH)) {
    const raw = JSON.parse(readFileSync(KEYS_PATH, "utf8"));
    if (raw.reuse === true) {
      log("Reusing throwaway keys from .spike-keys.json (reuse=true)");
      return Object.fromEntries(Object.entries(raw.keys).map(([k, v]) => [k, Keypair.fromSecret(v)]));
    }
    log("Existing .spike-keys.json without reuse=true; generating fresh throwaway keys");
  }
  const keys = {};
  for (const name of ["deployer", "owner", "spender", "approvedSeller", "unapprovedSeller"]) {
    keys[name] = Keypair.random();
  }
  writeFileSync(KEYS_PATH, JSON.stringify({
    warning: "Throwaway TESTNET keys for the HouseRules spike. Never fund on mainnet.",
    reuse: false,
    keys: Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, v.secret()])),
  }, null, 2) + "\n", { mode: 0o600 });
  chmodSync(KEYS_PATH, 0o600);
  return keys;
}
const keys = loadOrCreateKeys();
for (const [name, kp] of Object.entries(keys)) result.accounts[name] = kp.publicKey();
saveResult();

async function friendbot(kp, label) {
  const res = await fetch(`${FRIENDBOT}/?addr=${encodeURIComponent(kp.publicKey())}`);
  const body = await res.text();
  if (!res.ok && !body.includes("createAccountAlreadyExist")) {
    throw new Error(`friendbot ${label} failed: HTTP ${res.status} ${body.slice(0, 200)}`);
  }
  log("funded", label, kp.publicKey());
}

// ---------------------------------------------------------------- tx plumbing
async function buildTx(op, sorobanData, fee) {
  const source = await server.getAccount(keys.deployer.publicKey());
  const builder = new TransactionBuilder(source, {
    fee: String(fee),
    networkPassphrase: PASSPHRASE,
    ...(sorobanData ? { sorobanData } : {}),
  }).addOperation(op).setTimeout(180);
  return builder.build();
}

async function simulate(op) {
  const tx = await buildTx(op, undefined, INCLUSION_FEE);
  const sim = await server.simulateTransaction(tx);
  return { tx, sim };
}

function simError(sim) {
  return rpc.Api.isSimulationError(sim) ? sim.error : null;
}

function errorCodesFromText(text) {
  if (!text) return [];
  return [...String(text).matchAll(/Error\(Contract, #(\d+)\)/g)].map((m) => Number(m[1]));
}

function diagnosticErrorCodes(txResult) {
  const codes = new Set();
  const seen = new Set();
  const walk = (v) => {
    if (!v || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (v.type === "scvError" && v.error?.type === "sceContract") {
      codes.add(v.error.contractCode);
    }
    for (const val of Object.values(v)) {
      if (Array.isArray(val)) val.forEach(walk); else walk(val);
    }
  };
  for (const ev of txResult.diagnosticEventsXdr ?? []) walk(ev);
  return [...codes];
}

async function submit(tx, label) {
  tx.sign(keys.deployer);
  const hashHex = Buffer.from(tx.hash()).toString("hex");
  const send = await server.sendTransaction(tx);
  if (send.status === "ERROR") {
    const code = send.errorResult?.result?.type ?? "unknown";
    throw new Error(`${label}: sendTransaction ERROR (${code}), hash ${hashHex} not included`);
  }
  log(label, "submitted", hashHex, send.status);
  const deadline = Date.now() + 120_000;
  for (;;) {
    const got = await server.getTransaction(hashHex);
    if (got.status === rpc.Api.GetTransactionStatus.SUCCESS ||
        got.status === rpc.Api.GetTransactionStatus.FAILED) {
      return {
        hash: hashHex,
        status: got.status,
        ledger: got.ledger,
        feeChargedStroops: got.resultXdr.feeCharged.toString(),
        returnValue: got.returnValue ? scValToNative(got.returnValue) : undefined,
        errorCodes: diagnosticErrorCodes(got),
        explorer: `https://stellar.expert/explorer/testnet/tx/${hashHex}`,
      };
    }
    if (Date.now() > deadline) throw new Error(`${label}: tx ${hashHex} not found after 120s`);
    await sleep(2000);
  }
}

/** Simulate a succeeding op, assemble with its footprint/auth, submit. */
async function invokeOk(op, label, rebuildWithAuth) {
  const { sim } = await simulate(op);
  const err = simError(sim);
  if (err) throw new Error(`${label}: simulation failed: ${err}`);
  const data = sim.transactionData.build();
  const fee = INCLUSION_FEE + Number(data.resourceFee.toString());
  let finalOp = op;
  if (sim.result?.auth?.length) {
    // Preserve simulation auth entries (source-account credentials for
    // deployer-authorized creates, etc.).
    if (rebuildWithAuth) finalOp = rebuildWithAuth(sim.result.auth);
    else if (op.body.value.hostFunction.type === "hostFunctionTypeInvokeContract") {
      finalOp = rebuildInvoke(op, sim.result.auth);
    } else {
      log(label, "simulation returned auth entries but no rebuild fn; submitting without them");
    }
  }
  const tx = await buildTx(finalOp, data, fee);
  return submit(tx, label);
}

function rebuildInvoke(op, auth) {
  const fn = op.body.value.hostFunction.value;
  return Operation.invokeContractFunction({
    contract: Address.fromScAddress(fn.contractAddress).toString(),
    function: fn.functionName.toString(),
    args: fn.args,
    auth,
  });
}

async function readCall(contract, fnName, args) {
  const op = Operation.invokeContractFunction({ contract, function: fnName, args, auth: [] });
  const { sim } = await simulate(op);
  const err = simError(sim);
  if (err) throw new Error(`read ${fnName} failed: ${err}`);
  return scValToNative(sim.result.retval);
}

const addrVal = (a) => new Address(a).toScVal();
const i128Val = (n) => nativeToScVal(n, { type: "i128" });
const u32Val = (n) => nativeToScVal(n, { type: "u32" });
const delegatedSignerVal = (g) => xdr.ScVal.scvVec([
  xdr.ScVal.scvSymbol("Delegated"),
  xdr.ScVal.scvAddress(Address.fromString(g).toScAddress()),
]);

async function tokenBalance(address) {
  const v = await readCall(TOKEN, "balance", [addrVal(address)]);
  return BigInt(v);
}
async function balances(smart) {
  return {
    smart: (await tokenBalance(smart)).toString(),
    approvedSeller: (await tokenBalance(keys.approvedSeller.publicKey())).toString(),
    unapprovedSeller: (await tokenBalance(keys.unapprovedSeller.publicKey())).toString(),
  };
}

// ---------------------------------------------------------------- OZ auth
/**
 * Sign a simulation-returned smart-account auth entry for `ruleId` with a
 * Delegated G signer. Returns [signedEntry, nestedDelegatedEntry].
 */
async function signSmartAuth(entry, smartAccount, ruleId, signerKp) {
  const { sequence } = await server.getLatestLedger();
  const expiration = sequence + AUTH_EXPIRY_LEDGERS;
  const clone = xdr.SorobanAuthorizationEntry.fromXdr(entry.toXdr());
  const creds = clone.credentials;
  const addrCreds = creds.type === "sorobanCredentialsAddressV2"
    ? creds.addressV2 : creds.address;
  // Set expiration first: the signature payload commits to it.
  const withExpiry = new xdr.SorobanAuthorizationEntry({
    credentials: wrapCreds(creds.type, new xdr.SorobanAddressCredentials({
      address: addrCreds.address,
      nonce: addrCreds.nonce,
      signatureExpirationLedger: expiration,
      signature: xdr.ScVal.scvVoid(),
    })),
    rootInvocation: clone.rootInvocation,
  });
  const signaturePayload = hash(
    buildAuthorizationEntryPreimage(withExpiry, expiration, PASSPHRASE).toXdr());
  const preimage = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("account"),
      val: xdr.ScVal.scvAddress(Address.fromString(smartAccount).toScAddress()) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("context_rule_ids"),
      val: xdr.ScVal.scvVec([xdr.ScVal.scvU32(ruleId)]) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature_payload"),
      val: xdr.ScVal.scvBytes(signaturePayload) }),
  ]);
  const authPayload = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("context_rule_ids"),
      val: xdr.ScVal.scvVec([xdr.ScVal.scvU32(ruleId)]) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signers"),
      val: xdr.ScVal.scvMap([new xdr.ScMapEntry({
        key: delegatedSignerVal(signerKp.publicKey()),
        val: xdr.ScVal.scvBytes(Buffer.alloc(0)), // Delegated: empty bytes
      })]) }),
  ]);
  const signedEntry = new xdr.SorobanAuthorizationEntry({
    credentials: wrapCreds(creds.type, new xdr.SorobanAddressCredentials({
      address: addrCreds.address,
      nonce: addrCreds.nonce,
      signatureExpirationLedger: expiration,
      signature: authPayload,
    })),
    rootInvocation: clone.rootInvocation,
  });

  // Nested require_auth_for_args entry: Delegated G authorizes
  // smart_account.__check_auth(preimage).
  const nonce = BigInt("0x" + randomBytes(8).toString("hex")) - (1n << 63n);
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(smartAccount).toScAddress(),
        functionName: "__check_auth",
        args: [preimage],
      })),
    subInvocations: [],
  });
  const preimageXdr = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: hash(Buffer.from(PASSPHRASE)),
      nonce,
      signatureExpirationLedger: expiration,
      invocation,
    }));
  const signature = signerKp.sign(hash(preimageXdr.toXdr()));
  const nested = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: Address.fromString(signerKp.publicKey()).toScAddress(),
        nonce,
        signatureExpirationLedger: expiration,
        signature: xdr.ScVal.scvVec([xdr.ScVal.scvMap([
          new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("public_key"),
            val: xdr.ScVal.scvBytes(signerKp.rawPublicKey()) }),
          new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature"),
            val: xdr.ScVal.scvBytes(signature) }),
        ])]),
      })),
    rootInvocation: invocation,
  });
  return [signedEntry, nested];
}

function wrapCreds(type, addrCreds) {
  return type === "sorobanCredentialsAddressV2"
    ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(addrCreds)
    : xdr.SorobanCredentials.sorobanCredentialsAddress(addrCreds);
}

/** Build an unsigned auth entry for an invocation (for failing txs where
 *  simulation returns no usable auth entry). V2 credentials, random nonce. */
function manualAuthEntry(contract, fnName, args, credentialAddress) {
  const nonce = BigInt("0x" + randomBytes(8).toString("hex")) - (1n << 63n);
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
      new xdr.SorobanAddressCredentials({
        address: Address.fromString(credentialAddress).toScAddress(),
        nonce,
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      })),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: Address.fromString(contract).toScAddress(),
          functionName: fnName,
          args,
        })),
      subInvocations: [],
    }),
  });
}

// Footprint merging for submitted-failure txs.
function mergeSorobanData(datas) {
  const rw = new Map(), ro = new Map();
  let instructions = 0, diskReadBytes = 0, writeBytes = 0, resourceFee = 0n;
  for (const d of datas) {
    const res = d.resources;
    instructions = Math.max(instructions, res.instructions);
    diskReadBytes = Math.max(diskReadBytes, res.diskReadBytes);
    writeBytes = Math.max(writeBytes, res.writeBytes);
    resourceFee += BigInt(d.resourceFee.toString());
    for (const k of res.footprint.readWrite) rw.set(k.toXdr("base64"), k);
    for (const k of res.footprint.readOnly) ro.set(k.toXdr("base64"), k);
  }
  for (const k of rw.keys()) ro.delete(k);
  // Generous declared resources (testnet): actual charge is usage-based,
  // unused resource fee is refunded. Declaring too little would reject
  // the tx before inclusion and destroy the failure evidence.
  return new xdr.SorobanTransactionData({
    ext: datas[0].ext ?? xdr.SorobanTransactionDataExt.v0(),
    resources: new xdr.SorobanResources({
      footprint: new xdr.LedgerFootprint({
        readOnly: [...ro.values()],
        readWrite: [...rw.values()],
      }),
      instructions: Math.min(instructions * 2 + 5_000_000, 400_000_000),
      diskReadBytes: diskReadBytes * 2 + 100_000,
      writeBytes: writeBytes * 2 + 100_000,
    }),
    resourceFee: resourceFee * 3n + 1_000_000n,
  });
}

/**
 * Execute a smart-account-authorized invoke, succeeding or policy-refused.
 *
 * 1. Record-mode simulation (unsigned) yields the auth-entry template.
 *    Note: recording mode does not run __check_auth, so a refused payment
 *    simulates "successfully" here and its footprint misses policy keys.
 * 2. Sign the auth entries (OZ preimage-v1 + nested Delegated entry).
 * 3. Resimulate with signed auth: enforcing mode runs __check_auth and
 *    the policies. Success -> assemble from that footprint and submit.
 *    Refusal -> merge every footprint we have (record sim, read-call sims
 *    touching guard/cap/rule storage, cached footprints from earlier
 *    successful smart invokes, and the error response's footprint if the
 *    RPC returns one), then submit anyway: the policy panic is an
 *    execution failure, so the tx is included with fee charged.
 */
const cachedFootprints = [];
async function smartInvoke({ contract, fnName, args, smartAccount, ruleId, signerKp,
                             label, footprintSimOps = [] }) {
  const op = Operation.invokeContractFunction({ contract, function: fnName, args, auth: [] });
  const { sim } = await simulate(op);
  const recordErr = simError(sim);
  let template = null;
  const datas = [];
  if (!recordErr) {
    datas.push(sim.transactionData.build());
    template = (sim.result.auth ?? []).find((e) => {
      const c = e.credentials;
      if (c.type !== "sorobanCredentialsAddress" && c.type !== "sorobanCredentialsAddressV2") return false;
      const ac = c.type === "sorobanCredentialsAddressV2" ? c.addressV2 : c.address;
      return Address.fromScAddress(ac.address).toString() === smartAccount;
    }) ?? null;
  } else {
    log(label, "record simulation error:", String(recordErr).slice(0, 300));
  }
  if (!template) template = manualAuthEntry(contract, fnName, args, smartAccount);

  // Footprint sources gathered before signing (auth expiry clock starts
  // at signing). Tolerant: a read that fails post-revoke still leaves the
  // cached footprints from earlier successful invokes covering its keys.
  for (const simOp of footprintSimOps) {
    const { sim: s2 } = await simulate(simOp);
    if (simError(s2)) { log(label, "footprint sim op refused, skipping:", String(simError(s2)).slice(0, 160)); continue; }
    datas.push(s2.transactionData.build());
  }

  const authEntries = await signSmartAuth(template, smartAccount, ruleId, signerKp);
  const signedOp = Operation.invokeContractFunction({
    contract, function: fnName, args, auth: authEntries });
  const { sim: resim } = await simulate(signedOp);
  const err = simError(resim);
  let data;
  if (!err) {
    data = resim.transactionData.build();
    cachedFootprints.push(data);
  } else {
    log(label, "enforcing resimulation refused (expected for policy failures):",
        String(err).slice(0, 300));
    if (resim.transactionData) {
      try { datas.push(resim.transactionData.build()); log(label, "error response carried a footprint"); }
      catch { /* ignore */ }
    }
    datas.push(...cachedFootprints);
    if (!datas.length) throw new Error(`${label}: no footprint source for submitted failure`);
    data = mergeSorobanData(datas);
  }
  const fee = INCLUSION_FEE + Number(data.resourceFee.toString());
  const tx = await buildTx(signedOp, data, fee);
  const submitted = await submit(tx, label);
  return { ...submitted, simulationError: err ? String(err).slice(0, 500) : null,
           simulationErrorCodes: [...new Set([
             ...errorCodesFromText(err),
             ...diagnosticErrorCodes({ diagnosticEventsXdr: resim.events ?? [] }),
           ])] };
}

const transferArgs = (from, to, amount) => [addrVal(from), addrVal(to), i128Val(amount)];
const transferOp = (from, to, amount) => Operation.invokeContractFunction({
  contract: TOKEN, function: "transfer", args: transferArgs(from, to, amount), auth: [] });

// ---------------------------------------------------------------- main
async function main() {
  const health = await server.getHealth();
  log("RPC healthy, latest ledger", health.latestLedger, "token SAC", TOKEN);
  result.latestLedgerAtStart = health.latestLedger;

  for (const [label, kp] of Object.entries(keys)) await friendbot(kp, label);

  // Upload + deploy policy contracts (no constructor args).
  const deployed = {};
  for (const name of ["recipient_guard", "spending_limit_policy", "smart_account"]) {
    const wasm = readFileSync(WASMS[name]);
    const wasmHash = createHash("sha256").update(wasm).digest("hex");
    const up = await invokeOk(Operation.uploadContractWasm({ wasm }), `upload ${name}`);
    record({ name: `upload_${name}`, ...strip(up), wasmSha256: wasmHash, wasmBytes: wasm.length });
    deployed[name] = { wasmHash: Buffer.from(wasmHash, "hex") };
  }
  for (const name of ["recipient_guard", "spending_limit_policy"]) {
    const salt = randomBytes(32);
    const makeDeploy = (auth) => Operation.createCustomContract({
      address: Address.fromString(keys.deployer.publicKey()),
      wasmHash: deployed[name].wasmHash,
      salt, auth,
    });
    const dep = await invokeOk(makeDeploy([]), `deploy ${name}`, makeDeploy);
    deployed[name].id = String(dep.returnValue);
    result.contracts[name] = deployed[name].id;
    record({ name: `deploy_${name}`, ...strip(dep), contractId: deployed[name].id });
  }

  // Deploy smart account: owner Default rule 0, spender CallContract(token) rule 1.
  const recipientVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("address"),
      val: addrVal(keys.approvedSeller.publicKey()) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("muxed_id"),
      val: xdr.ScVal.scvVoid() }),
  ]);
  const accountSalt = randomBytes(32);
  const makeAccountDeploy = (auth) => Operation.createCustomContract({
    address: Address.fromString(keys.deployer.publicKey()),
    wasmHash: deployed.smart_account.wasmHash,
    salt: accountSalt,
    auth,
    constructorArgs: [
      delegatedSignerVal(keys.owner.publicKey()),
      delegatedSignerVal(keys.spender.publicKey()),
      addrVal(TOKEN),
      addrVal(deployed.spending_limit_policy.id),
      addrVal(deployed.recipient_guard.id),
      i128Val(CAP),
      u32Val(PERIOD_LEDGERS),
      u32Val(VALID_FOR_LEDGERS),
      xdr.ScVal.scvVec([recipientVal]),
    ],
  });
  const depAccount = await invokeOk(makeAccountDeploy([]), "deploy smart_account", makeAccountDeploy);
  const smart = String(depAccount.returnValue);
  result.contracts.smart_account = smart;
  record({ name: "deploy_smart_account", ...strip(depAccount), contractId: smart });

  const config = await readCall(smart, "get_config", []);
  log("get_config:", JSON.stringify(config, (k, v) =>
    typeof v === "bigint" ? v.toString() : v instanceof Address ? v.toString() : v));
  result.config = JSON.parse(JSON.stringify(config, (k, v) =>
    typeof v === "bigint" ? v.toString() : v instanceof Address ? v.toString() : v));
  const ownerRule = Number(config.owner_rule_id);
  const spenderRule = Number(config.spender_rule_id);
  saveResult();

  // Fund the smart account with native XLM via SAC (deployer is source+from).
  const fund = await invokeOk(transferOp(keys.deployer.publicKey(), smart, FUND_AMOUNT),
    "fund smart account");
  record({ name: "fund_smart_account", ...strip(fund),
           amountStroops: FUND_AMOUNT.toString(), balancesAfter: await balances(smart) });

  // Footprint sources for refused transfers: read calls touching the
  // guard allowlist, cap history and context-rule storage that
  // __check_auth reads, plus classic-account keys for the unapproved
  // seller and the delegated spender signer.
  const readOp = (contract, fnName, args) => Operation.invokeContractFunction({
    contract, function: fnName, args, auth: [] });
  const footprintOps = () => [
    readOp(deployed.recipient_guard.id, "get_recipients", [addrVal(smart), u32Val(spenderRule)]),
    readOp(deployed.spending_limit_policy.id, "get_spending_limit_data",
      [u32Val(spenderRule), addrVal(smart)]),
    readOp(smart, "get_context_rule", [u32Val(spenderRule)]),
    readOp(smart, "get_signer_id", [delegatedSignerVal(keys.spender.publicKey())]),
    readOp(smart, "get_config", []),
    transferOp(keys.deployer.publicKey(), keys.unapprovedSeller.publicKey(), 1n),
    transferOp(keys.spender.publicKey(), keys.deployer.publicKey(), 1n),
  ];

  // 1. Unapproved seller: submitted failure, fee charged, balances unchanged.
  const before1 = await balances(smart);
  const unapproved = await smartInvoke({
    contract: TOKEN, fnName: "transfer",
    args: transferArgs(smart, keys.unapprovedSeller.publicKey(), PAY_OK),
    smartAccount: smart, ruleId: spenderRule, signerKp: keys.spender,
    label: "pay unapproved seller", footprintSimOps: footprintOps(),
  });
  record({ name: "pay_unapproved_seller", ...strip(unapproved),
           amountStroops: PAY_OK.toString(), balancesBefore: before1,
           balancesAfter: await balances(smart) });

  // 2. Approved seller: success.
  const before2 = await balances(smart);
  const approved = await smartInvoke({
    contract: TOKEN, fnName: "transfer",
    args: transferArgs(smart, keys.approvedSeller.publicKey(), PAY_OK),
    smartAccount: smart, ruleId: spenderRule, signerKp: keys.spender,
    label: "pay approved seller",
  });
  record({ name: "pay_approved_seller", ...strip(approved),
           amountStroops: PAY_OK.toString(), balancesBefore: before2,
           balancesAfter: await balances(smart) });

  // 3. Over cap (1 XLM spent of 5 XLM cap; +5 XLM exceeds): submitted failure.
  const before3 = await balances(smart);
  const overCap = await smartInvoke({
    contract: TOKEN, fnName: "transfer",
    args: transferArgs(smart, keys.approvedSeller.publicKey(), PAY_OVER),
    smartAccount: smart, ruleId: spenderRule, signerKp: keys.spender,
    label: "pay over cap", footprintSimOps: footprintOps(),
  });
  record({ name: "pay_over_cap", ...strip(overCap),
           amountStroops: PAY_OVER.toString(), balancesBefore: before3,
           balancesAfter: await balances(smart) });

  // 4. Pause: owner removes spender signer; approved payment then fails.
  const spenderSignerId = Number(await readCall(smart, "get_signer_id",
    [delegatedSignerVal(keys.spender.publicKey())]));
  const pause = await smartInvoke({
    contract: smart, fnName: "remove_signer",
    args: [u32Val(spenderRule), u32Val(spenderSignerId)],
    smartAccount: smart, ruleId: ownerRule, signerKp: keys.owner,
    label: "pause (remove_signer)",
  });
  record({ name: "pause_remove_signer", ...strip(pause), spenderSignerId });

  const before4 = await balances(smart);
  const pausedPay = await smartInvoke({
    contract: TOKEN, fnName: "transfer",
    args: transferArgs(smart, keys.approvedSeller.publicKey(), PAY_OK),
    smartAccount: smart, ruleId: spenderRule, signerKp: keys.spender,
    label: "pay while paused", footprintSimOps: footprintOps(),
  });
  record({ name: "pay_while_paused", ...strip(pausedPay),
           amountStroops: PAY_OK.toString(), balancesBefore: before4,
           balancesAfter: await balances(smart) });

  // 5. Revoke: owner removes spender rule; payment then fails (rule gone).
  const revoke = await smartInvoke({
    contract: smart, fnName: "remove_context_rule",
    args: [u32Val(spenderRule)],
    smartAccount: smart, ruleId: ownerRule, signerKp: keys.owner,
    label: "revoke (remove_context_rule)",
  });
  record({ name: "revoke_remove_context_rule", ...strip(revoke) });

  const before5 = await balances(smart);
  const revokedPay = await smartInvoke({
    contract: TOKEN, fnName: "transfer",
    args: transferArgs(smart, keys.approvedSeller.publicKey(), PAY_OK),
    smartAccount: smart, ruleId: spenderRule, signerKp: keys.spender,
    label: "pay after revoke", footprintSimOps: footprintOps(),
  });
  record({ name: "pay_after_revoke", ...strip(revokedPay),
           amountStroops: PAY_OK.toString(), balancesBefore: before5,
           balancesAfter: await balances(smart) });

  result.finishedAt = new Date().toISOString();
  saveResult();
  log("SPIKE DONE. Evidence:", RESULT_PATH);
}

function strip(r) {
  const { returnValue, ...rest } = r;
  return rest;
}

main().catch((e) => {
  result.error = String(e?.stack ?? e);
  saveResult();
  console.error("SPIKE FAILED:", e);
  process.exit(1);
});
