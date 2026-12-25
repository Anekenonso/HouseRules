#!/usr/bin/env node
// Sponsored seller-claim proof — Stellar TESTNET ONLY.
//
// Proves, with throwaway keys generated in memory (never written to
// disk, never printed):
//   1. A seller account can be created holding exactly 0 XLM, with a
//      USDC trustline, reserves sponsored by the platform
//      (begin/createAccount(0)/changeTrust/end sandwich).
//   2. The seller can receive and later move her own balance while
//      still holding 0 XLM (she signs; a relayer fee-bumps).
//   3. Platform keys (sponsor + relayer, the strongest position the
//      platform ever holds) cannot move her principal: classic
//      payment, add-signer, account-merge, trustline-removal and a
//      Soroban SAC `transfer` with a platform-signed auth entry all
//      fail. Classic bad-auth transactions are rejected before ledger
//      inclusion (recorded as such, with the locally computed hash
//      and a Horizon 404 check); the SAC attempt is submitted to
//      Soroban RPC and its on-chain outcome recorded either way.
//   4. The one power a sponsor DOES retain — revoking sponsorship of
//      reserves — is demonstrated on a separate throwaway account so
//      it is governed explicitly, not discovered later. Revocation
//      cannot move principal; it makes the account owe its own
//      reserves, so it must be treated as a destructive admin action
//      (see docs/SPONSORED-CLAIM-PROOF.md).
//
// A test asset (HRTEST, issued by the throwaway platform key) stands
// in for claim balance where a funded balance is needed, because
// testnet USDC needs a faucet/DEX leg; the USDC trustline itself is
// the real Circle testnet USDC asset. Where the DEX leg succeeds the
// seller is also funded with real testnet USDC and the SAC attempt
// runs against the USDC SAC; otherwise that leg is reported
// UNVERIFIED in the evidence, never silently passed.
//
// Usage (from scripts/, deps installed):
//   node sponsored-claim-proof.mjs [--out evidence.json]
// Exit code 0 only if every assertion holds. No mainnet mode exists:
// the network passphrase is hard-coded to testnet and friendbot
// funding is required, so this cannot spend real funds.
import { writeFileSync } from "node:fs";
import {
  Asset,
  BASE_FEE,
  Contract,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
} from "@stellar/stellar-sdk";

const PASSPHRASE = Networks.TESTNET;
if (!PASSPHRASE.includes("Test SDF Network")) throw new Error("testnet only");
const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const soroban = new rpc.Server("https://soroban-testnet.stellar.org");
const USDC = new Asset(
  "USDC",
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
);
const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

const outIdx = process.argv.indexOf("--out");
const outPath = outIdx >= 0 ? process.argv[outIdx + 1] : null;
const evidence = {
  network: "testnet",
  passphrase: PASSPHRASE,
  startedAt: new Date().toISOString(),
  steps: [],
  assertions: [],
};
const log = (step, data) => {
  evidence.steps.push({ step, ...data });
  console.log(step, JSON.stringify(data));
};
const assert = (name, ok, detail = "") => {
  evidence.assertions.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`);
  if (!ok) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function friendbot(kp, label) {
  const res = await fetch(
    `https://friendbot.stellar.org?addr=${encodeURIComponent(kp.publicKey())}`,
  );
  if (!res.ok) throw new Error(`friendbot ${label}: HTTP ${res.status}`);
  await res.json().catch(() => ({}));
  log("friendbot", { label, address: kp.publicKey() });
}

async function build(sourceKp, ops, fee = BASE_FEE) {
  const account = await horizon.loadAccount(sourceKp.publicKey());
  const builder = new TransactionBuilder(account, {
    fee,
    networkPassphrase: PASSPHRASE,
  });
  for (const op of ops) builder.addOperation(op);
  return builder.setTimeout(180).build();
}

async function submit(tx, signers, label) {
  for (const kp of signers) tx.sign(kp);
  const hash = Buffer.from(tx.hash()).toString("hex");
  try {
    const res = await horizon.submitTransaction(tx);
    log(label, { hash, included: true, successful: res.successful, ledger: res.ledger });
    return { hash, included: true, successful: res.successful };
  } catch (e) {
    const codes = e?.response?.data?.extras?.result_codes ?? null;
    // Confirm non-inclusion honestly instead of assuming it.
    let lookup = null;
    try {
      const found = await horizon.transactions().transaction(hash).call();
      lookup = { included: true, successful: found.successful };
    } catch {
      lookup = { included: false };
    }
    log(label, { hash, included: lookup.included, successful: false, resultCodes: codes });
    return { hash, included: lookup.included, successful: false, resultCodes: codes };
  }
}

async function accountState(address) {
  const a = await horizon.loadAccount(address);
  return {
    balances: Object.fromEntries(
      a.balances.map((b) => [
        b.asset_type === "native" ? "XLM" : `${b.asset_code}:${b.asset_issuer}`,
        b.balance,
      ]),
    ),
    signers: a.signers.map((s) => ({ key: s.key, weight: s.weight })),
    thresholds: a.thresholds,
    numSponsoring: a.num_sponsoring,
    numSponsored: a.num_sponsored,
    subentryCount: a.subentry_count,
  };
}
const xlmOf = (state) => state.balances.XLM ?? "0";

async function sponsoredCreate(platform, seller, assets, label) {
  const ops = [
    Operation.beginSponsoringFutureReserves({ sponsoredId: seller.publicKey() }),
    Operation.createAccount({ destination: seller.publicKey(), startingBalance: "0" }),
    ...assets.map((asset) =>
      Operation.changeTrust({ asset, source: seller.publicKey() }),
    ),
    // Harden thresholds inside the same sandwich: default 0/0/0 is
    // safe only while the seller is the sole signer; 1/1/1 makes the
    // requirement explicit if a signer is ever added by the seller.
    Operation.setOptions({
      lowThreshold: 1,
      medThreshold: 1,
      highThreshold: 1,
      source: seller.publicKey(),
    }),
    Operation.endSponsoringFutureReserves({ source: seller.publicKey() }),
  ];
  const tx = await build(platform, ops, String(Number(BASE_FEE) * ops.length));
  return submit(tx, [platform, seller], label);
}

async function main() {
  const platform = Keypair.random(); // sponsor + issuer (worst case)
  const relayer = Keypair.random(); // fee-bump only
  const seller = Keypair.random();
  const seller2 = Keypair.random(); // revocation demonstration only
  const HRTEST = new Asset("HRTEST", platform.publicKey());
  evidence.addresses = {
    platform: platform.publicKey(),
    relayer: relayer.publicKey(),
    seller: seller.publicKey(),
    seller2RevocationDemo: seller2.publicKey(),
    usdcIssuer: USDC.getIssuer(),
    usdcSac: USDC_SAC,
  };

  await friendbot(platform, "platform");
  await friendbot(relayer, "relayer");
  await sleep(2000);

  // 1. Sponsored creation at 0 XLM (USDC + HRTEST trustlines).
  const created = await sponsoredCreate(platform, seller, [USDC, HRTEST], "sponsored-create-seller");
  assert("sponsored creation included+successful", created.included && created.successful);
  let state = await accountState(seller.publicKey());
  log("seller-state-after-create", state);
  assert("seller holds exactly 0 XLM", Number(xlmOf(state)) === 0, xlmOf(state));
  assert(
    "seller is sole signer",
    state.signers.length === 1 && state.signers[0].key === seller.publicKey(),
  );
  assert("reserves sponsored (num_sponsored>=3)", state.numSponsored >= 3, String(state.numSponsored));
  assert("thresholds hardened to 1/1/1",
    state.thresholds.low_threshold === 1 &&
    state.thresholds.med_threshold === 1 &&
    state.thresholds.high_threshold === 1);

  // 2. Fund claim balance (test asset) + try real testnet USDC leg.
  const fundTx = await build(platform, [
    Operation.payment({ destination: seller.publicKey(), asset: HRTEST, amount: "10" }),
  ]);
  const funded = await submit(fundTx, [platform], "fund-seller-hrtest");
  assert("claim balance funded", funded.successful);

  let usdcFunded = false;
  try {
    const trustTx = await build(platform, [Operation.changeTrust({ asset: USDC })]);
    await submit(trustTx, [platform], "platform-usdc-trustline");
    const swapTx = await build(
      platform,
      [
        Operation.pathPaymentStrictSend({
          sendAsset: Asset.native(),
          sendAmount: "20",
          destination: platform.publicKey(),
          destAsset: USDC,
          destMin: "0.0000001",
          path: [],
        }),
      ],
      "100000",
    );
    const swap = await submit(swapTx, [platform], "platform-xlm-to-usdc-dex");
    if (swap.successful) {
      const payTx = await build(platform, [
        Operation.payment({ destination: seller.publicKey(), asset: USDC, amount: "2" }),
      ]);
      const pay = await submit(payTx, [platform], "fund-seller-usdc");
      usdcFunded = pay.successful;
    }
  } catch (e) {
    log("usdc-leg-error", { message: String(e?.message ?? e) });
  }
  log("usdc-leg", { usdcFunded, status: usdcFunded ? "proven" : "UNVERIFIED (DEX/faucet leg)" });

  // 3. Positive control: seller moves her own balance at 0 XLM,
  //    relayer fee-bumps and cannot alter the inner transaction.
  const inner = await build(seller, [
    Operation.payment({ destination: platform.publicKey(), asset: HRTEST, amount: "1" }),
  ]);
  inner.sign(seller);
  const bumped = TransactionBuilder.buildFeeBumpTransaction(
    relayer,
    BASE_FEE,
    inner,
    PASSPHRASE,
  );
  const moved = await submit(bumped, [relayer], "seller-pays-via-fee-bump");
  assert("seller payment via fee-bump succeeded", moved.successful);
  state = await accountState(seller.publicKey());
  assert("seller still 0 XLM after paying", Number(xlmOf(state)) === 0, xlmOf(state));

  // 4. Platform-principal attempts. Every one must fail.
  const attempts = [];
  const attempt = async (label, ops, signers = [platform, relayer]) => {
    const tx = await build(platform, ops, String(Number(BASE_FEE) * ops.length));
    const r = await submit(tx, signers, label);
    attempts.push({ label, ...r });
    assert(`${label} failed`, !r.successful, JSON.stringify(r.resultCodes ?? ""));
    return r;
  };
  await attempt("platform-pay-out-hrtest", [
    Operation.payment({
      destination: platform.publicKey(),
      asset: HRTEST,
      amount: "9",
      source: seller.publicKey(),
    }),
  ]);
  await attempt("platform-add-self-as-signer", [
    Operation.setOptions({
      signer: { ed25519PublicKey: platform.publicKey(), weight: 1 },
      source: seller.publicKey(),
    }),
  ]);
  await attempt("platform-account-merge", [
    Operation.accountMerge({ destination: platform.publicKey(), source: seller.publicKey() }),
  ]);
  await attempt("platform-remove-trustline-with-balance", [
    Operation.changeTrust({ asset: HRTEST, limit: "0", source: seller.publicKey() }),
  ]);
  await attempt("platform-pay-out-usdc", [
    Operation.payment({
      destination: platform.publicKey(),
      asset: USDC,
      amount: "1",
      source: seller.publicKey(),
    }),
  ]);

  // 4b. Soroban SAC transfer with platform-signed auth entry for seller.
  if (usdcFunded) {
    try {
      const account = await horizon.loadAccount(platform.publicKey());
      const contract = new Contract(USDC_SAC);
      let tx = new TransactionBuilder(account, {
        fee: "1000000",
        networkPassphrase: PASSPHRASE,
      })
        .addOperation(
          contract.call(
            "transfer",
            nativeToScVal(seller.publicKey(), { type: "address" }),
            nativeToScVal(platform.publicKey(), { type: "address" }),
            nativeToScVal(10_000_000n, { type: "i128" }),
          ),
        )
        .setTimeout(180)
        .build();
      tx = await soroban.prepareTransaction(tx);
      const op = tx.operations[0];
      const latest = await soroban.getLatestLedger();
      const signedAuth = [];
      for (const entry of op.auth ?? []) {
        // Wrong signer on purpose: platform key signing for seller.
        signedAuth.push(
          await authorizeEntry(entry, platform, latest.sequence + 100, PASSPHRASE),
        );
      }
      op.auth = signedAuth;
      tx.sign(platform);
      const hash = Buffer.from(tx.hash()).toString("hex");
      const sent = await soroban.sendTransaction(tx);
      let final = null;
      for (let i = 0; i < 30; i++) {
        await sleep(2000);
        const got = await soroban.getTransaction(hash).catch(() => null);
        if (got && got.status !== "NOT_FOUND") { final = got; break; }
      }
      log("platform-sac-transfer", {
        hash,
        sendStatus: sent.status,
        finalStatus: final?.status ?? "NOT_FOUND",
      });
      assert(
        "platform SAC transfer failed on-chain",
        final?.status === "FAILED",
        final?.status ?? "NOT_FOUND",
      );
      attempts.push({ label: "platform-sac-transfer", hash, included: final?.status === "FAILED", successful: false });
    } catch (e) {
      log("platform-sac-transfer-error", { message: String(e?.message ?? e) });
      assert("platform SAC transfer failed on-chain", false, "error path — see log, UNVERIFIED");
    }
  } else {
    log("platform-sac-transfer", { status: "UNVERIFIED — seller USDC leg not funded this run" });
  }

  // 5. Sponsor revocation power, on a separate throwaway account.
  const created2 = await sponsoredCreate(platform, seller2, [USDC], "sponsored-create-seller2");
  assert("seller2 sponsored creation succeeded", created2.successful);
  const revokeOps = () => [
    Operation.revokeTrustlineSponsorship({
      account: seller2.publicKey(),
      asset: USDC,
    }),
    Operation.revokeAccountSponsorship({ account: seller2.publicKey() }),
  ];
  // At 0 XLM the protocol itself refuses revocation: the sponsored
  // account cannot cover its own reserves (op_low_reserve, included
  // as a failed transaction). A sponsor cannot strand a 0-XLM seller
  // by revoking underneath her.
  const revokeAtZeroTx = await build(platform, revokeOps(), String(Number(BASE_FEE) * 2));
  const revokeAtZero = await submit(revokeAtZeroTx, [platform], "sponsor-revoke-at-0xlm");
  assert("revocation at 0 XLM refused (op_low_reserve)",
    revokeAtZero.included && !revokeAtZero.successful &&
    JSON.stringify(revokeAtZero.resultCodes ?? "").includes("op_low_reserve"),
    JSON.stringify(revokeAtZero.resultCodes ?? ""));
  // Once the account can cover its own reserves, revocation succeeds
  // and simply transfers reserve liability to the account; balances
  // and signers are untouched. That is the exact boundary of sponsor
  // power and why sponsor-key custody still matters.
  const fund2Tx = await build(platform, [
    Operation.payment({ destination: seller2.publicKey(), asset: Asset.native(), amount: "2" }),
  ]);
  await submit(fund2Tx, [platform], "fund-seller2-2xlm");
  const revokeTx = await build(platform, revokeOps(), String(Number(BASE_FEE) * 2));
  const revoked = await submit(revokeTx, [platform], "sponsor-revokes-seller2-reserves");
  assert("revocation succeeds once reserves are coverable", revoked.successful);
  const state2 = await accountState(seller2.publicKey()).catch((e) => ({ error: String(e) }));
  log("seller2-state-after-revoke", state2);
  assert("seller2 sponsorship fully revoked", state2.numSponsored === 0, String(state2.numSponsored));
  assert("seller2 XLM untouched by revocation", Number(xlmOf(state2)) === 2, xlmOf(state2));
  log("revocation-finding", {
    revokeAtZeroSucceeded: revokeAtZero.successful,
    revokeAfterFundingSucceeded: revoked.successful,
    meaning:
      "Sponsor cannot revoke reserves out from under a 0-XLM seller " +
      "(op_low_reserve). Revocation only transfers reserve liability " +
      "once the account can cover it; it never moves principal or " +
      "changes signers. Sponsor key custody + never-revoke policy " +
      "still required.",
  });

  // 6. Final state: principal + signers untouched by every attempt.
  state = await accountState(seller.publicKey());
  log("seller-final-state", state);
  const hrtest = state.balances[`HRTEST:${platform.publicKey()}`];
  assert("seller HRTEST balance intact (9)", hrtest === "9.0000000", hrtest);
  if (usdcFunded) {
    const usdc = state.balances[`USDC:${USDC.getIssuer()}`];
    assert("seller USDC balance intact (2)", usdc === "2.0000000", usdc);
  }
  assert("seller still sole signer at end",
    state.signers.length === 1 && state.signers[0].key === seller.publicKey());
  assert("seller still 0 XLM at end", Number(xlmOf(state)) === 0, xlmOf(state));

  evidence.finishedAt = new Date().toISOString();
  evidence.attempts = attempts;
  evidence.usdcFunded = usdcFunded;
  if (outPath) writeFileSync(outPath, JSON.stringify(evidence, null, 2) + "\n");
  console.log(JSON.stringify({ assertions: evidence.assertions }, null, 2));
  if (evidence.assertions.some((a) => !a.ok)) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
