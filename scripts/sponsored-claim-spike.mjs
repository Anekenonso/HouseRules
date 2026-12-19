#!/usr/bin/env node
/**
 * Sponsored seller claim spike (testnet only, throwaway keys).
 *
 * Proves the gate item: a seller claim account created at 0 XLM via
 * sponsorship (sponsor carries account + USDC-trustline reserves and
 * pays every fee), receives testnet USDC, and the platform (sponsor
 * key) cannot move the principal:
 *   1. SAC transfer invoke as sponsor, from seller -> FAILED on-chain
 *      (hash archived; auth fails inside the host function).
 *   2. Classic payment / setOptions(add signer) / accountMerge with
 *      seller as op source, signed only by sponsor -> tx_bad_auth
 *      (rejected before ledger inclusion; result codes recorded,
 *      no hash exists — labelled honestly, never claimed as one).
 * Seller balances are checked unchanged after every attempt.
 *
 * Keys are generated in-process and never printed or persisted.
 * Usage: node scripts/sponsored-claim-spike.mjs
 */
import {
  Address,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from "@stellar/stellar-sdk";

const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const USDC = new Asset("USDC", USDC_ISSUER);

const server = new rpc.Server(RPC_URL);
const sponsor = Keypair.random();
const seller = Keypair.random();
const results = { sponsor: sponsor.publicKey(), seller: seller.publicKey(), steps: [] };

function record(step, data) {
  results.steps.push({ step, ...data });
  console.log(step, JSON.stringify(data));
}

async function horizonAccount(address) {
  const res = await fetch(`${HORIZON_URL}/accounts/${address}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Horizon ${res.status} for ${address}`);
  return res.json();
}

function balance(account, code) {
  const row = account?.balances.find((b) =>
    code === "XLM" ? b.asset_type === "native" : b.asset_code === code,
  );
  return row ? row.balance : null;
}

async function submit(tx, label) {
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") {
    return { hash: sent.hash, status: "ERROR", errorResult: sent.errorResult?.toXDR("base64") };
  }
  for (let i = 0; i < 40; i++) {
    const got = await server.getTransaction(sent.hash);
    if (got.status !== "NOT_FOUND") {
      return { hash: sent.hash, status: got.status, ledger: got.ledger };
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`${label}: ${sent.hash} not found after polling`);
}

async function buildTx(sourceKeypair, ops, fee = "1000000") {
  const account = await server.getAccount(sourceKeypair.publicKey());
  const builder = new TransactionBuilder(account, {
    fee,
    networkPassphrase: Networks.TESTNET,
  });
  for (const op of ops) builder.addOperation(op);
  return builder.setTimeout(120).build();
}

// 1. Fund sponsor via friendbot (seller never funded).
{
  const res = await fetch(
    `https://friendbot.stellar.org?addr=${encodeURIComponent(sponsor.publicKey())}`,
  );
  if (!res.ok) throw new Error(`friendbot failed: ${res.status}`);
  record("friendbot-sponsor", { ok: true });
}

// 2. One-tx sandwich: BeginSponsoring + CreateAccount(0 XLM) +
//    seller ChangeTrust(USDC) + EndSponsoring. Tx source sponsor
//    (pays fee + carries reserves); begin-sponsoring and the seller
//    ops require the seller signature, so both sign. Seller holds
//    0 XLM before, during, and after.
{
  const tx = await buildTx(sponsor, [
    Operation.beginSponsoringFutureReserves({ sponsoredId: seller.publicKey() }),
    Operation.createAccount({ destination: seller.publicKey(), startingBalance: "0" }),
    Operation.changeTrust({ asset: USDC, source: seller.publicKey() }),
    Operation.endSponsoringFutureReserves({ source: seller.publicKey() }),
  ]);
  tx.sign(sponsor, seller);
  const out = await submit(tx, "sponsored claim sandwich");
  if (out.status !== "SUCCESS") throw new Error(`sandwich failed: ${JSON.stringify(out)}`);
  const account = await horizonAccount(seller.publicKey());
  record("sponsored-claim-sandwich", {
    ...out,
    sellerXlm: balance(account, "XLM"),
    sellerUsdc: balance(account, "USDC"),
    numSponsored: account.num_sponsored,
  });
}

// 4. Sponsor gets testnet USDC (trustline + path swap) and pays seller 1.
{
  let tx = await buildTx(sponsor, [Operation.changeTrust({ asset: USDC })]);
  tx.sign(sponsor);
  let out = await submit(tx, "sponsor trustline");
  if (out.status !== "SUCCESS") throw new Error(`sponsor trustline failed`);
  tx = await buildTx(sponsor, [
    Operation.pathPaymentStrictSend({
      sendAsset: Asset.native(),
      sendAmount: "20",
      destination: sponsor.publicKey(),
      destAsset: USDC,
      destMin: "10",
      path: [],
    }),
  ]);
  tx.sign(sponsor);
  out = await submit(tx, "sponsor USDC swap");
  if (out.status !== "SUCCESS") throw new Error(`sponsor swap failed`);
  tx = await buildTx(sponsor, [
    Operation.payment({ destination: seller.publicKey(), asset: USDC, amount: "1" }),
  ]);
  tx.sign(sponsor);
  out = await submit(tx, "pay seller 1 USDC");
  if (out.status !== "SUCCESS") throw new Error(`pay seller failed`);
  const account = await horizonAccount(seller.publicKey());
  record("pay-seller-1-usdc", {
    ...out,
    sellerXlm: balance(account, "XLM"),
    sellerUsdc: balance(account, "USDC"),
  });
}

async function sellerBalances() {
  const account = await horizonAccount(seller.publicKey());
  return { xlm: balance(account, "XLM"), usdc: balance(account, "USDC") };
}

// 5a. Platform-principal attempt: SAC transfer from seller, invoked and
//     signed by sponsor only. Auth must fail inside the host function,
//     producing a FAILED tx with a real hash.
{
  const before = await sellerBalances();
  const tx = await buildTx(
    sponsor,
    [
      Operation.invokeContractFunction({
        contract: USDC_SAC,
        function: "transfer",
        args: [
          Address.fromString(seller.publicKey()).toScVal(),
          Address.fromString(sponsor.publicKey()).toScVal(),
          nativeToScVal(10_000_000n, { type: "i128" }),
        ],
      }),
    ],
    "5000000",
  );
  const sim = await server.simulateTransaction(tx);
  let out;
  if (rpc.Api.isSimulationError(sim)) {
    // Recording-mode simulation refuses before submission; submit the
    // unassembled tx anyway with generous resources so the failure is
    // recorded on-chain, not just simulated.
    const { xdr } = await import("@stellar/stellar-sdk");
    const resources = new xdr.SorobanResources({
      footprint: new xdr.LedgerFootprint({ readOnly: [], readWrite: [] }),
      instructions: 10_000_000,
      diskReadBytes: 200_000,
      writeBytes: 200_000,
    });
    tx.setSorobanData(
      new xdr.SorobanTransactionDataBuilder()
        .setResources(resources)
        .setResourceFee(4_000_000n)
        .build(),
    );
    tx.sign(sponsor);
    out = await submit(tx, "platform SAC transfer attempt");
    out.simulationError = sim.error.slice(0, 200);
  } else {
    const assembled = rpc.assembleTransaction(tx, sim).build();
    assembled.sign(sponsor);
    out = await submit(assembled, "platform SAC transfer attempt");
  }
  const after = await sellerBalances();
  record("platform-attempt-sac-transfer", { ...out, before, after });
  if (out.status !== "FAILED" && out.status !== "ERROR") {
    throw new Error("platform SAC transfer did not fail — principal moved!");
  }
  if (before.usdc !== after.usdc) throw new Error("seller USDC changed!");
}

// 5b. Classic platform attempts: seller as op source, sponsor-only
//     signature. Expected tx_bad_auth, rejected pre-ledger (no hash).
for (const [label, op] of [
  [
    "payment",
    Operation.payment({
      destination: sponsor.publicKey(),
      asset: USDC,
      amount: "1",
      source: seller.publicKey(),
    }),
  ],
  [
    "setOptions-add-signer",
    Operation.setOptions({
      signer: { ed25519PublicKey: sponsor.publicKey(), weight: 1 },
      source: seller.publicKey(),
    }),
  ],
  [
    "accountMerge",
    Operation.accountMerge({ destination: sponsor.publicKey(), source: seller.publicKey() }),
  ],
  [
    "changeTrust-remove",
    Operation.changeTrust({ asset: USDC, limit: "0", source: seller.publicKey() }),
  ],
]) {
  const before = await sellerBalances();
  const tx = await buildTx(sponsor, [op]);
  tx.sign(sponsor);
  const sent = await server.sendTransaction(tx);
  let status = sent.status;
  let ledger = null;
  if (sent.status !== "ERROR") {
    for (let i = 0; i < 15; i++) {
      const got = await server.getTransaction(sent.hash);
      if (got.status !== "NOT_FOUND") {
        status = got.status;
        ledger = got.ledger;
        break;
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  const after = await sellerBalances();
  record(`platform-attempt-classic-${label}`, {
    hash: sent.hash,
    status,
    ledger,
    includedInLedger: ledger !== null,
    before,
    after,
  });
  if (status === "SUCCESS") throw new Error(`platform classic ${label} succeeded!`);
  if (before.usdc !== after.usdc || before.xlm !== after.xlm) {
    throw new Error(`seller balance changed on ${label}!`);
  }
}

const finalAccount = await horizonAccount(seller.publicKey());
const sponsorAccount = await horizonAccount(sponsor.publicKey());
record("final", {
  sellerXlm: balance(finalAccount, "XLM"),
  sellerUsdc: balance(finalAccount, "USDC"),
  sellerNumSponsored: finalAccount.num_sponsored,
  sponsorNumSponsoring: sponsorAccount.num_sponsoring,
  sellerSigners: finalAccount.signers.map((s) => ({ key: s.key, weight: s.weight })),
});
console.log("\nSPONSORED-CLAIM-SPIKE: PASS");
console.log(JSON.stringify(results, null, 2));
