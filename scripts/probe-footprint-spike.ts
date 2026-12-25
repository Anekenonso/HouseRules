/**
 * Testnet spike: genuine recorded-refusal probes through the production
 * envelope builder (src/lib/testnet/chain-client.ts).
 *
 * Deploys a throwaway ruled account (external Ed25519 payer/spender,
 * cap 2 testnet USDC, one approved seller), funds it with 10 testnet
 * USDC, then submits:
 *   1. unapproved probe 0.1 USDC to an unapproved destination -> 4108
 *   2. over-cap probe 2.1 USDC to the approved seller        -> 3221
 *   3. approved payment 1 USDC                               -> SUCCESS
 * All keys are throwaway and friendbot-funded; testnet only.
 *
 * Run: bun scripts/probe-footprint-spike.ts
 */
import { randomBytes } from "node:crypto";
import {
  Address,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { signerToScVal } from "smart-account-kit";
import { buildPaymentEnvelope, server } from "../src/lib/testnet/chain-client";
import { NETWORK, contracts, type SignerIdentity } from "../src/lib/testnet/constants";

const TESTNET = { ...NETWORK, ...contracts() };
import { contractSigner, pinAuthDigestSigner } from "../src/lib/auth/signer-identity";
import { recipientScVal } from "../src/lib/stellar/kit-adapter";

const relayer = Keypair.random();
const sponsor = Keypair.random();
const seller = Keypair.random();
const payerKp = Keypair.random();
const spenderKp = Keypair.random();

const identity = (kp: Keypair): SignerIdentity => ({
  kind: "pin-ed25519",
  publicKey: Buffer.from(kp.rawPublicKey()).toString("base64url"),
});

async function friendbot(kp: Keypair, label: string) {
  const res = await fetch(
    `https://friendbot.stellar.org?addr=${encodeURIComponent(kp.publicKey())}`,
  );
  if (!res.ok) throw new Error(`friendbot ${label}: ${res.status}`);
  console.log(label, kp.publicKey());
}

async function send(tx: Transaction, signer: Keypair, label: string) {
  tx.sign(signer);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`${label} send ERROR ${sent.hash}`);
  for (let i = 0; i < 40; i++) {
    const got = await server.getTransaction(sent.hash);
    if (got.status !== "NOT_FOUND") {
      const diagnostics = JSON.stringify(
        (got as { diagnosticEventsXdr?: unknown }).diagnosticEventsXdr ?? [],
        (_k, v) => (typeof v === "bigint" ? v.toString() : v),
      );
      const codes = [...diagnostics.matchAll(/"error":\{"contract":(\d+)\}|Error\(Contract, #(\d+)\)/g)]
        .map((m) => Number(m[1] ?? m[2]));
      console.log(label, got.status, sent.hash, "ledger", got.ledger,
        "codes", [...new Set(codes)]);
      return { hash: sent.hash, status: got.status, ledger: got.ledger, codes };
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`${label} not found after polling`);
}

async function classic(source: Keypair, op: Parameters<TransactionBuilder["addOperation"]>[0], label: string) {
  const tx = new TransactionBuilder(await server.getAccount(source.publicKey()), {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  }).addOperation(op).setTimeout(120).build();
  return send(tx, source, label);
}

async function invoke(source: Keypair, contract: string, fn: string, args: xdr.ScVal[], label: string) {
  const tx = new TransactionBuilder(await server.getAccount(source.publicKey()), {
    fee: "2000000",
    networkPassphrase: Networks.TESTNET,
  }).addOperation(Operation.invokeContractFunction({ contract, function: fn, args }))
    .setTimeout(120).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${label}: ${sim.error}`);
  const retval = sim.result?.retval ? scValToNative(sim.result.retval) : undefined;
  const result = await send(rpc.assembleTransaction(tx, sim).build(), source, label);
  return { ...result, retval };
}

async function main() {
  await friendbot(relayer, "relayer");
  await friendbot(sponsor, "sponsor");
  await friendbot(seller, "seller");
  const usdc = new Asset("USDC", TESTNET.usdcIssuer);
  await classic(seller, Operation.changeTrust({ asset: usdc }), "seller trustline");
  await classic(sponsor, Operation.changeTrust({ asset: usdc }), "sponsor trustline");
  await classic(sponsor, Operation.pathPaymentStrictSend({
    sendAsset: Asset.native(),
    sendAmount: "20",
    destination: sponsor.publicKey(),
    destAsset: usdc,
    destMin: "10",
    path: [],
  }), "sponsor USDC swap");

  const deployTx = new TransactionBuilder(await server.getAccount(relayer.publicKey()), {
    fee: "2000000",
    networkPassphrase: Networks.TESTNET,
  }).addOperation(Operation.createCustomContract({
    address: Address.fromString(relayer.publicKey()),
    wasmHash: Buffer.from(TESTNET.accountWasmHash, "hex"),
    salt: randomBytes(32),
    constructorArgs: [
      signerToScVal(contractSigner(identity(payerKp))),
      signerToScVal(contractSigner(identity(spenderKp))),
      Address.fromString(TESTNET.usdcSac).toScVal(),
      Address.fromString(TESTNET.spendingLimit).toScVal(),
      Address.fromString(TESTNET.recipientGuard).toScVal(),
      nativeToScVal(20_000_000n, { type: "i128" }), // cap 2 testnet USDC
      nativeToScVal(TESTNET.periodLedgers, { type: "u32" }),
      nativeToScVal(TESTNET.validForLedgers, { type: "u32" }),
      xdr.ScVal.scvVec([recipientScVal(seller.publicKey())]),
    ],
  })).setTimeout(120).build();
  const deploySim = await server.simulateTransaction(deployTx);
  if (rpc.Api.isSimulationError(deploySim)) throw new Error(`deploy: ${deploySim.error}`);
  const account = String(scValToNative(deploySim.result!.retval));
  await send(rpc.assembleTransaction(deployTx, deploySim).build(), relayer, "deploy ruled account");
  console.log("ruled account", account);

  await invoke(sponsor, TESTNET.usdcSac, "transfer", [
    Address.fromString(sponsor.publicKey()).toScVal(),
    Address.fromString(account).toScVal(),
    nativeToScVal(100_000_000n, { type: "i128" }),
  ], "fund 10 testnet USDC");

  const signer = pinAuthDigestSigner({
    identity: identity(spenderKp),
    sign: async (data) => spenderKp.sign(Buffer.from(data)),
  });
  const probe = async (label: string, destination: string, amountStroops: bigint, submitRefusal: boolean) => {
    const envelope = await buildPaymentEnvelope({
      relayerPublicKey: relayer.publicKey(),
      account,
      seller: destination,
      amountStroops,
      signer,
      submitRefusal,
    });
    const tx = TransactionBuilder.fromXDR(envelope, Networks.TESTNET) as Transaction;
    console.log(label, "envelope fee", tx.fee);
    return send(tx, relayer, label);
  };

  const unapproved = await probe("unapproved probe 0.1", sponsor.publicKey(), 1_000_000n, true);
  const overCap = await probe("over-cap probe 2.1", seller.publicKey(), 21_000_000n, true);
  const approved = await probe("approved payment 1", seller.publicKey(), 10_000_000n, false);

  const ok =
    unapproved.status === "FAILED" && unapproved.codes.includes(4108) &&
    overCap.status === "FAILED" && overCap.codes.includes(3221) &&
    approved.status === "SUCCESS";
  console.log(ok ? "SPIKE PASS" : "SPIKE FAIL");
  if (!ok) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
