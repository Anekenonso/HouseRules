#!/usr/bin/env node
/**
 * HouseRules gate A spike: smart-account-kit 0.11.1 signing, testnet only.
 *
 * Proves, with throwaway keys, the adapter path in
 * src/lib/stellar/kit-adapter.ts:
 *   1. deploy a fresh HouseRules account (same WASM as the spike ruled
 *      account; custom constructor creates owner + spender rules carrying
 *      BOTH the custom recipient_guard and the stock spending_limit policy);
 *   3. spender (Delegated G) pays an approved seller — auth signed with kit
 *      primitives (computeEntryAuthDigest + externalSigners.signAuthEntry);
 *   4. spender pays an unapproved seller — submitted, recorded refusal;
 *   5. spender pays over-cap to the approved seller — submitted refusal;
 *   6. payer adds then removes a probe rule carrying both policies.
 *
 * Native SAC stands in for the USDC SAC so the proof needs no faucet; the
 * guard derives its token from the rule's CallContract target, so the
 * mechanism is identical. USDC-SAC payment is UNVERIFIED by this script.
 *
 * Secrets: generated locally into keys.json (gitignored), never printed.
 * Public results: state.json + stdout. No mainnet: network is hard-coded.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import {
  Address, Keypair, Networks, Operation, StrKey, TransactionBuilder,
  hash, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import {
  MemoryStorage, SmartAccountKit, computeEntryAuthDigest,
  createDelegatedSigner, signerToScVal,
} from "smart-account-kit";

const RPC_URL = "https://soroban-testnet.stellar.org";
const PASSPHRASE = Networks.TESTNET;
const ACCOUNT_WASM_HASH =
  "f433bcddac259064a0af1288ebb12cbbc87c07eaeb5a4dcc9796f58c6a466cf3"; // spike ruled account code
const GUARD = "CB35EQNL2TBNADVRKGUQC7UD35DAGKBALCNAVWVI756WK3KT5ZHD54CB";
const SPENDING = "CCC4SB7Q64CR6UBKZ2VW4BQCPZJBER6CZONRMBNVHX6DP2LVUJ3AJZ3Q";
const NATIVE_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const SCHEME = "preimage-v1"; // stellar-accounts 0.8.0; kit does not know f433… yet
const AUTH_TTL_LEDGERS = 12;

const server = new rpc.Server(RPC_URL);
const log = (...a) => console.log(...a);

// ---------- local throwaway keys / public state ----------
function loadJson(path, fallback) {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback;
}
const keys = loadJson("keys.json", null) ?? (() => {
  const k = {};
  for (const role of ["payer", "spender", "seller", "unapproved", "relayer"]) {
    k[role] = Keypair.random().secret();
  }
  writeFileSync("keys.json", JSON.stringify(k, null, 2), { mode: 0o600 });
  return k;
})();
const kp = Object.fromEntries(
  Object.entries(keys).map(([r, s]) => [r, Keypair.fromSecret(s)]),
);
const state = loadJson("state.json", { hashes: {} });
const saveState = () => writeFileSync("state.json", JSON.stringify(state, null, 2));
for (const [role, k] of Object.entries(kp)) log(role, k.publicKey());

// Kit instance: proves constructor config for a self-built WASM hash.
// webauthnVerifierAddress is required by the constructor even when no
// passkey is used; the guard address is a syntactically valid placeholder
// here and is never called in this delegated-only proof. Production must
// pass the real deployed WebAuthn verifier.
const kit = new SmartAccountKit({
  rpcUrl: RPC_URL,
  networkPassphrase: PASSPHRASE,
  accountWasmHash: ACCOUNT_WASM_HASH,
  acceptedWasmHashes: [ACCOUNT_WASM_HASH],
  acceptedBirthWasmHashes: [ACCOUNT_WASM_HASH],
  authDigestSchemes: { [ACCOUNT_WASM_HASH]: SCHEME },
  webauthnVerifierAddress: GUARD, // placeholder, see above
  storage: new MemoryStorage(),
  indexerUrl: false,
  signatureExpirationLedgers: AUTH_TTL_LEDGERS,
});
kit.externalSigners.addFromSecret(keys.payer);
kit.externalSigners.addFromSecret(keys.spender);
log("kit acceptedWasmHashes", kit.acceptedWasmHashes);

// ---------- helpers ----------
async function friendbot(pub) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${pub}`);
  log("friendbot", pub.slice(0, 8), r.status);
}
async function latestLedger() {
  return (await server.getLatestLedger()).sequence;
}
async function buildTx(op) {
  const source = await server.getAccount(kp.relayer.publicKey());
  return new TransactionBuilder(source, {
    fee: "1000000", networkPassphrase: PASSPHRASE,
  }).addOperation(op).setTimeout(120).build();
}
async function sendAndPoll(tx, label) {
  tx.sign(kp.relayer);
  const sent = await server.sendTransaction(tx);
  log(label, "send", sent.status, sent.hash);
  if (sent.status === "ERROR") throw new Error(`${label} send ERROR ${JSON.stringify(sent.errorResult?.toXdr("base64"))}`);
  for (let i = 0; i < 30; i++) {
    const got = await server.getTransaction(sent.hash);
    if (got.status !== "NOT_FOUND") {
      log(label, "final", got.status, "ledger", got.ledger);
      return { hash: sent.hash, status: got.status, ledger: got.ledger, result: got };
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`${label} not found after polling`);
}

/** AuthPayload ScVal: {context_rule_ids, signers:{Delegated(addr): empty}} */
function authPayloadScVal(ruleIds, delegatedAddresses) {
  const signerEntries = delegatedAddresses.map((addr) => new xdr.ScMapEntry({
    key: signerToScVal(createDelegatedSigner(addr)),
    val: xdr.ScVal.scvBytes(Buffer.alloc(0)),
  }));
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("context_rule_ids"),
      val: xdr.ScVal.scvVec(ruleIds.map((id) => xdr.ScVal.scvU32(id))),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("signers"),
      val: xdr.ScVal.scvMap(signerEntries),
    }),
  ]);
}
function addressSignatureScVal(pub, sig) {
  return xdr.ScVal.scvVec([xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("public_key"), val: xdr.ScVal.scvBytes(StrKey.decodeEd25519PublicKey(pub)) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature"), val: xdr.ScVal.scvBytes(sig) }),
  ])]);
}

/**
 * Sign a smart-account auth entry for Delegated signers using kit
 * primitives only. Returns [signedEntry, ...nestedDelegatedEntries].
 * This is the exact code path kit.multiSigners uses internally, exposed
 * here because multiSigners requires a passkey-connected wallet.
 */
async function signDelegated(entry, ruleIds, delegatedAddresses, expiration) {
  // Simulation returns AddressV2 credentials on Protocol 30; preserve type.
  const creds = entry.credentials.address ?? entry.credentials.addressV2;
  const credFields = {
    address: creds.address,
    nonce: creds.nonce,
    signatureExpirationLedger: expiration,
    signature: authPayloadScVal(ruleIds, delegatedAddresses),
  };
  const signed = new xdr.SorobanAuthorizationEntry({
    credentials: entry.credentials.type === "sorobanCredentialsAddressV2"
      ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(
          new xdr.SorobanAddressCredentials(credFields))
      : xdr.SorobanCredentials.sorobanCredentialsAddress(
          new xdr.SorobanAddressCredentials(credFields)),
    rootInvocation: entry.rootInvocation,
  });
  const { delegatedAuthArgs } = computeEntryAuthDigest(
    PASSPHRASE, signed, expiration, ruleIds, SCHEME,
  );
  const accountId = Address.fromScAddress(creds.address).toString();
  const nested = [];
  for (const addr of delegatedAddresses) {
    const nonce = BigInt("0x" + randomBytes(8).toString("hex")) & ((1n << 63n) - 1n);
    const invocation = new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: Address.fromString(accountId).toScAddress(),
          functionName: "__check_auth",
          args: delegatedAuthArgs,
        })),
      subInvocations: [],
    });
    const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
      new xdr.HashIdPreimageSorobanAuthorization({
        networkId: hash(Buffer.from(PASSPHRASE)),
        nonce, signatureExpirationLedger: expiration, invocation,
      }));
    const { signedAuthEntry } = await kit.externalSigners.signAuthEntry(
      preimage.toXdr("base64"), addr,
    );
    nested.push(new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: Address.fromString(addr).toScAddress(),
          nonce, signatureExpirationLedger: expiration,
          signature: addressSignatureScVal(addr, Buffer.from(signedAuthEntry, "base64")),
        })),
      rootInvocation: invocation,
    }));
  }
  return [signed, ...nested];
}

/**
 * Invoke `contract.fn(args)` where the smart account must authorize.
 * Simulates unsigned to learn the auth tree, signs the account entry for
 * `ruleIds`/`delegated`, re-simulates, assembles, submits via relayer.
 * With submitRefusal, a failing re-simulation still submits using the
 * first simulation's footprint/resources (recorded refusal).
 */
async function invokeAsAccount({ contract, fn, args, ruleIds, delegated, label, submitRefusal = false }) {
  const op = (auth) => Operation.invokeContractFunction({ contract, function: fn, args, auth });
  const tx0 = await buildTx(op([]));
  const sim0 = await server.simulateTransaction(tx0);
  if (rpc.Api.isSimulationError(sim0)) throw new Error(`${label} sim0: ${sim0.error}`);
  const accountEntry = (sim0.result.auth ?? []).find((e) => {
    const c = e.credentials.address ?? e.credentials.addressV2;
    return c && Address.fromScAddress(c.address).toString() === state.account;
  });
  if (!accountEntry) throw new Error(`${label}: no auth entry for account in sim`);
  const expiration = (await latestLedger()) + AUTH_TTL_LEDGERS;
  const auth = await signDelegated(accountEntry, ruleIds, delegated, expiration);
  const tx1 = await buildTx(op(auth));
  const sim1 = await server.simulateTransaction(tx1);
  if (rpc.Api.isSimulationError(sim1)) {
    log(label, "re-simulation error:", sim1.error.split("\n")[0]);
    if (!submitRefusal) throw new Error(`${label} sim1: ${sim1.error}`);
    // Assemble from sim0 footprint/resources, keep signed auth + real args.
    const assembled = rpc.assembleTransaction(tx0, sim0).build();
    const sorobanData = assembled.toEnvelope().v1.tx.ext.sorobanData;
    const source = await server.getAccount(kp.relayer.publicKey());
    const refusalTx = new TransactionBuilder(source, {
      fee: assembled.fee, networkPassphrase: PASSPHRASE,
    }).addOperation(Operation.invokeHostFunction({
      func: assembled.operations[0].func, auth,
    })).setSorobanData(sorobanData).setTimeout(120).build();
    return sendAndPoll(refusalTx, label);
  }
  const assembled = rpc.assembleTransaction(tx1, sim1).build();
  const out = await sendAndPoll(assembled, label);
  out.retval = sim1.result?.retval ? scValToNative(sim1.result.retval) : null;
  return out;
}

// ---------- 1. fund classic accounts ----------
if (!state.funded) {
  for (const role of ["payer", "spender", "seller", "unapproved", "relayer"]) {
    await friendbot(kp[role].publicKey());
  }
  state.funded = true; saveState();
}

// ---------- 2. deploy fresh HouseRules account ----------
// NOTE: this WASM is a custom wrapper, NOT the stock OZ account kit
// deploys. Its constructor is
//   (owner: Signer, spender: Signer, token, spending_limit_policy,
//    recipient_guard_policy, spending_limit: i128, period_ledgers: u32,
//    valid_for_ledgers: u32, initial_recipients: Vec<Recipient>)
// so kit.createWallet() (signers+policies constructor) cannot deploy it.
// Deploy is stellar-sdk; kit supplies signer encoding + signing primitives.
function recipientScVal(address) {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("address"), val: Address.fromString(address).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("muxed_id"), val: xdr.ScVal.scvVoid() }),
  ]);
}
async function readAccount(fn, args = []) {
  const tx = await buildTx(Operation.invokeContractFunction({ contract: state.account, function: fn, args }));
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn} sim: ${sim.error}`);
  return scValToNative(sim.result.retval);
}
if (!state.account) {
  const salt = randomBytes(32);
  const constructorArgs = [
    signerToScVal(createDelegatedSigner(kp.payer.publicKey())),
    signerToScVal(createDelegatedSigner(kp.spender.publicKey())),
    Address.fromString(NATIVE_SAC).toScVal(),
    Address.fromString(SPENDING).toScVal(),
    Address.fromString(GUARD).toScVal(),
    nativeToScVal(10_0000000n, { type: "i128" }),
    nativeToScVal(17280, { type: "u32" }),
    nativeToScVal(100000, { type: "u32" }),
    xdr.ScVal.scvVec([recipientScVal(kp.seller.publicKey())]),
  ];
  const mkOp = (auth) => Operation.createCustomContract({
    address: Address.fromString(kp.relayer.publicKey()),
    wasmHash: Buffer.from(ACCOUNT_WASM_HASH, "hex"),
    salt, constructorArgs, auth,
  });
  const sim = await server.simulateTransaction(await buildTx(mkOp([])));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`deploy sim: ${sim.error}`);
  const { authorizeEntry } = await import("@stellar/stellar-sdk");
  const expiration = (await latestLedger()) + AUTH_TTL_LEDGERS;
  const auth = [];
  for (const e of sim.result.auth ?? []) {
    auth.push(e.credentials.type === "sorobanCredentialsAddress"
      ? await authorizeEntry(e, kp.relayer, expiration, PASSPHRASE) : e);
  }
  const tx2 = await buildTx(mkOp(auth));
  const sim2 = await server.simulateTransaction(tx2);
  if (rpc.Api.isSimulationError(sim2)) throw new Error(`deploy sim2: ${sim2.error}`);
  const out = await sendAndPoll(rpc.assembleTransaction(tx2, sim2).build(), "deploy");
  state.account = Address.fromScVal(sim2.result.retval).toString();
  state.hashes.deploy = out.hash; saveState();
  log("account", state.account);
}
if (state.spenderRuleId === undefined) {
  const config = await readAccount("get_config");
  log("get_config", JSON.stringify(config, (k, v) => typeof v === "bigint" ? v.toString() : v));
  state.config = JSON.parse(JSON.stringify(config, (k, v) => typeof v === "bigint" ? v.toString() : v));
  state.spenderRuleId = config.spender_rule_id;
  state.ownerRuleId = config.owner_rule_id;
  saveState();
}

// ---------- 3. fund account with native SAC (payer -> account, 100 XLM) ----------
// Payer sources this tx, so SAC transfer auth is source-account credentials.
if (!state.hashes.fund) {
  const args = [
    Address.fromString(kp.payer.publicKey()).toScVal(),
    Address.fromString(state.account).toScVal(),
    nativeToScVal(100_0000000n, { type: "i128" }),
  ];
  const source = await server.getAccount(kp.payer.publicKey());
  const tx = new TransactionBuilder(source, {
    fee: "1000000", networkPassphrase: PASSPHRASE,
  }).addOperation(Operation.invokeContractFunction({
    contract: NATIVE_SAC, function: "transfer", args,
  })).setTimeout(120).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`fund sim: ${sim.error}`);
  const assembled = rpc.assembleTransaction(tx, sim).build();
  assembled.sign(kp.payer);
  const sent = await server.sendTransaction(assembled);
  log("fund send", sent.status, sent.hash);
  for (let i = 0; i < 30; i++) {
    const got = await server.getTransaction(sent.hash);
    if (got.status !== "NOT_FOUND") { log("fund final", got.status); break; }
    await new Promise((r) => setTimeout(r, 2000));
  }
  state.hashes.fund = sent.hash; saveState();
}

// ---------- 5/6/7. spender payments ----------
const RULE = state.spenderRuleId;
async function pay(to, stroops, label, submitRefusal) {
  const args = [
    Address.fromString(state.account).toScVal(),
    Address.fromString(to).toScVal(),
    nativeToScVal(stroops, { type: "i128" }),
  ];
  return invokeAsAccount({
    contract: NATIVE_SAC, fn: "transfer", args,
    ruleIds: [RULE], delegated: [kp.spender.publicKey()], label, submitRefusal,
  });
}
if (!state.hashes.payApproved) {
  const out = await pay(kp.seller.publicKey(), 1_0000000n, "pay-approved-1XLM", false);
  state.hashes.payApproved = out.hash; state.payApprovedStatus = out.status; saveState();
}
if (!state.hashes.payUnapproved) {
  const out = await pay(kp.unapproved.publicKey(), 1_0000000n, "pay-unapproved-1XLM", true);
  state.hashes.payUnapproved = out.hash; state.payUnapprovedStatus = out.status; saveState();
}
if (!state.hashes.payOverCap) {
  const out = await pay(kp.seller.publicKey(), 20_0000000n, "pay-overcap-20XLM", true);
  state.hashes.payOverCap = out.hash; state.payOverCapStatus = out.status; saveState();
}


// ---------- 8. payer adds + removes a probe rule with BOTH policies ----------
// Proves add_context_rule with a custom policy through the same adapter
// signing path (owner rule, Delegated payer). Throwaway account only:
// a second spender-capable rule must never exist on a live ruled account.
if (!state.hashes.addProbeRule) {
  const guardParams = xdr.ScVal.scvMap([new xdr.ScMapEntry({
    key: xdr.ScVal.scvSymbol("recipients"),
    val: xdr.ScVal.scvVec([recipientScVal(kp.seller.publicKey())]),
  })]);
  const spendingParams = kit.convertPolicyParams("spending_limit", {
    spending_limit: 10_0000000n, period_ledgers: 17280,
  });
  let policies = null;
  try {
    policies = kit.buildPoliciesScVal(
      new Map([[GUARD, guardParams], [SPENDING, spendingParams]]),
      new Map([[GUARD, "custom"], [SPENDING, "spending_limit"]]),
    );
    log("buildPoliciesScVal: ok");
  } catch (e) {
    log("buildPoliciesScVal unavailable unconnected:", e.message);
    policies = xdr.ScVal.scvMap(
      [[GUARD, guardParams], [SPENDING, spendingParams]]
        .sort(([a], [b]) => Buffer.compare(
          Address.fromString(a).toScVal().toXdr(), Address.fromString(b).toScVal().toXdr()))
        .map(([addr, params]) => new xdr.ScMapEntry({
          key: Address.fromString(addr).toScVal(), val: params,
        })));
  }
  const validUntil = (await latestLedger()) + 100_000;
  const out = await invokeAsAccount({
    contract: state.account, fn: "add_context_rule",
    args: [
      xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("CallContract"), Address.fromString(NATIVE_SAC).toScVal()]),
      nativeToScVal("probe", { type: "string" }),
      nativeToScVal(validUntil, { type: "u32" }),
      xdr.ScVal.scvVec([signerToScVal(createDelegatedSigner(kp.payer.publicKey()))]), // payer-only: spender rule would hit WeakerSpenderRuleBlocked (4206)
      policies,
    ],
    ruleIds: [state.ownerRuleId ?? 0], delegated: [kp.payer.publicKey()],
    label: "add_context_rule-probe",
  });
  state.hashes.addProbeRule = out.hash;
  state.probeRuleId = out.retval?.id;
  saveState();
  log("probeRuleId", state.probeRuleId);
}
if (!state.hashes.removeProbeRule && state.probeRuleId !== undefined) {
  const out = await invokeAsAccount({
    contract: state.account, fn: "remove_context_rule",
    args: [nativeToScVal(state.probeRuleId, { type: "u32" })],
    ruleIds: [state.ownerRuleId ?? 0], delegated: [kp.payer.publicKey()],
    label: "remove_context_rule-probe",
  });
  state.hashes.removeProbeRule = out.hash; saveState();
}

log("STATE", JSON.stringify(state, null, 2));
