import { describe, expect, it } from "vitest";
import {
  Account,
  Address,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import {
  DEFAULT_DAILY_FEE_BUDGET_STROOPS,
  DemoBudgetGuard,
  InMemoryIdempotencyRegistry,
  SlidingWindowRateLimiter,
  relayPayment,
  relayerConfigFromEnv,
  type EnvelopeSubmitter,
  type RelayerDeps,
} from "@/lib/stellar/relayer";

const relayer = Keypair.random();
const seller = Keypair.random().publicKey();
const smartAccount = StrKey.encodeContract(Buffer.alloc(32, 1));
const token = StrKey.encodeContract(Buffer.alloc(32, 2));

function envelope(amount = "1000000", sequence = "100"): string {
  const args = [
    Address.fromString(smartAccount).toScVal(),
    Address.fromString(seller).toScVal(),
    nativeToScVal(BigInt(amount), { type: "i128" }),
  ];
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: Address.fromString(smartAccount).toScAddress(),
        nonce: xdr.Int64.fromString("999"),
        signatureExpirationLedger: 999_999,
        signature: xdr.ScVal.scvVec([xdr.ScVal.scvBytes(Buffer.alloc(64, 3))]),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function:
        xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({
            contractAddress: Address.fromString(token).toScAddress(),
            functionName: "transfer",
            args,
          }),
        ),
      subInvocations: [],
    }),
  });
  return new TransactionBuilder(new Account(relayer.publicKey(), sequence), {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.invokeContractFunction({
        contract: token,
        function: "transfer",
        args,
        auth: [entry],
      }),
    )
    .setTimeout(300)
    .build()
    .toXDR();
}

function intent(key: string, amount = "1000000", sequence = "100") {
  return {
    idempotencyKey: key,
    network: "testnet",
    purpose: "payment",
    smartAccount,
    seller,
    token,
    amountStroops: amount,
    signedEnvelopeXdr: envelope(amount, sequence),
  };
}

function deps(submitter: EnvelopeSubmitter, overrides: Partial<RelayerDeps> = {}): RelayerDeps {
  return {
    config: relayerConfigFromEnv({ RELAYER_SECRET_KEY: relayer.secret() }),
    registry: new InMemoryIdempotencyRegistry(),
    budget: new DemoBudgetGuard({ maxSubmissions: 10, maxFeeStroops: 10_000_000n }),
    submitter,
    ...overrides,
  };
}

const successSubmitter = (counter: { calls: number }): EnvelopeSubmitter =>
  async (tx) => {
    counter.calls += 1;
    return { outcome: "success", hash: Buffer.from(tx.hash()).toString("hex"), ledger: 123 };
  };

describe("relayer config", () => {
  it("defaults daily fee reservations to 20 XLM / 100 submissions, env can only lower", () => {
    expect(DEFAULT_DAILY_FEE_BUDGET_STROOPS).toBe(200_000_000n);
    expect(relayerConfigFromEnv({}).dailyFeeBudgetStroops).toBe(200_000_000n);
    expect(relayerConfigFromEnv({}).dailyMaxSubmissions).toBe(100);
    expect(
      relayerConfigFromEnv({ RELAYER_DAILY_MAX_SUBMISSIONS: "10000" }).dailyMaxSubmissions,
    ).toBe(100);
    expect(
      relayerConfigFromEnv({ RELAYER_DAILY_FEE_BUDGET_STROOPS: "50000000" })
        .dailyFeeBudgetStroops,
    ).toBe(50_000_000n);
  });
  it("placeholder/missing secret is labelled not configured, never echoed", () => {
    expect(relayerConfigFromEnv({}).reason).toBe("relayer_not_configured");
    const placeholder = relayerConfigFromEnv({
      RELAYER_SECRET_KEY: "replace-in-deployment-platform-only",
    });
    expect(placeholder.configured).toBe(false);
    expect(placeholder.reason).toBe("relayer_misconfigured");
    expect(placeholder.relayerPublicKey).toBeNull();
  });
  it("mainnet is selectable via public; mismatched endpoints are refused", () => {
    const mainnet = relayerConfigFromEnv({
      RELAYER_SECRET_KEY: relayer.secret(),
      NEXT_PUBLIC_STELLAR_NETWORK: "public",
    });
    expect(mainnet.network).toBe("mainnet");
    expect(mainnet.horizonUrl).toBe("https://horizon.stellar.org");
    expect(mainnet.reason).toBe("ok");
    expect(
      relayerConfigFromEnv({
        RELAYER_SECRET_KEY: relayer.secret(),
        STELLAR_HORIZON_URL: "https://horizon.stellar.org",
      }).reason,
    ).toBe("network_mismatch");
    expect(
      relayerConfigFromEnv({
        RELAYER_SECRET_KEY: relayer.secret(),
        NEXT_PUBLIC_STELLAR_NETWORK: "public",
        STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
      }).reason,
    ).toBe("network_mismatch");
  });
  it("unconfigured relay returns 503 and does not claim the key", async () => {
    const registry = new InMemoryIdempotencyRegistry();
    const outcome = await relayPayment(intent("key-unconfigured-01"), {
      config: relayerConfigFromEnv({}),
      registry,
      budget: new DemoBudgetGuard({ maxSubmissions: 10, maxFeeStroops: 10_000_000n }),
    });
    expect(outcome).toMatchObject({ ok: false, httpStatus: 503, code: "relayer_not_configured" });
    expect(await registry.get("key-unconfigured-01")).toBeUndefined();
  });
});

describe("idempotency: never double-pay", () => {
  it("duplicate key+envelope returns prior result, submitter runs once", async () => {
    const counter = { calls: 0 };
    const d = deps(successSubmitter(counter));
    const first = await relayPayment(intent("key-duplicate-0001"), d);
    const second = await relayPayment(intent("key-duplicate-0001"), d);
    expect(counter.calls).toBe(1);
    expect(first).toMatchObject({ ok: true, result: { status: "submitted", duplicate: false } });
    expect(second).toMatchObject({ ok: true, result: { status: "submitted", duplicate: true } });
    if (first.ok && second.ok) expect(second.result.txHash).toBe(first.result.txHash);
  });
  it("same envelope under a new key is still a duplicate", async () => {
    const counter = { calls: 0 };
    const d = deps(successSubmitter(counter));
    const body = intent("key-envelope-00001");
    await relayPayment(body, d);
    const again = await relayPayment({ ...body, idempotencyKey: "key-envelope-00002" }, d);
    expect(counter.calls).toBe(1);
    expect(again).toMatchObject({ ok: true, result: { duplicate: true } });
  });
  it("same key with a different envelope is a 409 conflict", async () => {
    const counter = { calls: 0 };
    const d = deps(successSubmitter(counter));
    await relayPayment(intent("key-conflict-00001"), d);
    const conflict = await relayPayment(intent("key-conflict-00001", "2000000", "101"), d);
    expect(conflict).toMatchObject({ ok: false, httpStatus: 409, code: "idempotency_conflict" });
    expect(counter.calls).toBe(1);
  });
  it("unknown outcome is recorded and never resubmitted", async () => {
    const counter = { calls: 0 };
    const d = deps(async () => {
      counter.calls += 1;
      throw new Error("network reset after send");
    });
    const first = await relayPayment(intent("key-unknown-000001"), d);
    const retry = await relayPayment(intent("key-unknown-000001"), d);
    expect(counter.calls).toBe(1);
    expect(first).toMatchObject({ ok: true, httpStatus: 202, result: { status: "unknown" } });
    expect(retry).toMatchObject({ ok: true, result: { status: "unknown", duplicate: true } });
  });
  it("submitted-failure refusal returns hash + decoded code", async () => {
    const d = deps(async (tx) => ({
      outcome: "failed_on_chain",
      hash: Buffer.from(tx.hash()).toString("hex"),
      ledger: 456,
      refusalCode: 4108,
    }));
    const outcome = await relayPayment(
      { ...intent("key-refusal-000001"), purpose: "recorded_refusal", expectedRefusalCode: 4108 },
      d,
    );
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.status).toBe("failed_on_chain");
      expect(outcome.result.refusal?.reason).toBe("unapproved_seller");
      expect(outcome.result.explorerUrl).toContain("/explorer/testnet/tx/");
    }
  });
});

describe("rate limit + demo budget", () => {
  it("sliding window limiter blocks after the limit", () => {
    const limiter = new SlidingWindowRateLimiter({ limit: 2, windowMs: 60_000 });
    expect(limiter.checkAndRecord("ip", 1_000).allowed).toBe(true);
    expect(limiter.checkAndRecord("ip", 2_000).allowed).toBe(true);
    const blocked = limiter.checkAndRecord("ip", 3_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(limiter.checkAndRecord("ip", 62_000).allowed).toBe(true);
  });
  it("budget exhaustion returns 429 and releases the idempotency claim", async () => {
    const counter = { calls: 0 };
    const registry = new InMemoryIdempotencyRegistry();
    const d = deps(successSubmitter(counter), {
      registry,
      budget: new DemoBudgetGuard({ maxSubmissions: 1, maxFeeStroops: 10_000_000n }),
    });
    await relayPayment(intent("key-budget-0000001"), d);
    const blocked = await relayPayment(intent("key-budget-0000002", "1000000", "101"), d);
    expect(blocked).toMatchObject({ ok: false, httpStatus: 429, code: "demo_budget_exhausted" });
    expect(counter.calls).toBe(1);
    expect(await registry.get("key-budget-0000002")).toBeUndefined();
  });
  it("fee budget guard accounts stroops exactly", () => {
    const budget = new DemoBudgetGuard({ maxSubmissions: 10, maxFeeStroops: 150_000n });
    expect(budget.tryReserve(100_000n)).not.toBeNull();
    expect(budget.tryReserve(100_000n)).toBeNull();
    const reservation = budget.tryReserve(50_000n);
    expect(reservation).not.toBeNull();
    reservation?.release();
    expect(budget.tryReserve(50_000n)).not.toBeNull();
  });
});
