import { describe, expect, it } from "vitest";
import {
  Account,
  Address,
  Asset,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import {
  MAX_FEE_STROOPS,
  feeWithinCap,
  inspectEnvelope,
  validatePaymentIntent,
  type PaymentIntent,
} from "@/lib/stellar/payment";

const relayer = Keypair.random();
const seller = Keypair.random().publicKey();
const smartAccount = StrKey.encodeContract(Buffer.alloc(32, 1));
const token = StrKey.encodeContract(Buffer.alloc(32, 2));
const AMOUNT = "1000000"; // 0.1 USDC in stroops

function transferArgs(amount = AMOUNT) {
  return [
    Address.fromString(smartAccount).toScVal(),
    Address.fromString(seller).toScVal(),
    nativeToScVal(BigInt(amount), { type: "i128" }),
  ];
}

function authEntry(opts: { address?: string; signed?: boolean; sourceAccount?: boolean } = {}) {
  const credentials = opts.sourceAccount
    ? xdr.SorobanCredentials.sorobanCredentialsSourceAccount()
    : xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: Address.fromString(opts.address ?? smartAccount).toScAddress(),
          nonce: xdr.Int64.fromString("12345"),
          signatureExpirationLedger: 999_999,
          signature:
            opts.signed === false
              ? xdr.ScVal.scvVoid()
              : xdr.ScVal.scvVec([xdr.ScVal.scvBytes(Buffer.alloc(64, 7))]),
        }),
      );
  return new xdr.SorobanAuthorizationEntry({
    credentials,
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function:
        xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({
            contractAddress: Address.fromString(token).toScAddress(),
            functionName: "transfer",
            args: transferArgs(),
          }),
        ),
      subInvocations: [],
    }),
  });
}

function sorobanEnvelope(
  opts: {
    source?: Keypair;
    fee?: string;
    auth?: xdr.SorobanAuthorizationEntry[];
    amount?: string;
    signWith?: Keypair;
    expired?: boolean;
    classic?: boolean;
  } = {},
): string {
  const source = opts.source ?? relayer;
  const builder = new TransactionBuilder(new Account(source.publicKey(), "100"), {
    fee: opts.fee ?? "100000",
    networkPassphrase: Networks.TESTNET,
  });
  if (opts.classic) {
    builder.addOperation(
      Operation.payment({ destination: seller, asset: Asset.native(), amount: "0.1" }),
    );
  } else {
    builder.addOperation(
      Operation.invokeContractFunction({
        contract: token,
        function: "transfer",
        args: transferArgs(opts.amount),
        auth: opts.auth ?? [authEntry()],
      }),
    );
  }
  if (opts.expired) {
    const past = Math.floor(Date.now() / 1000) - 60;
    builder.setTimebounds(0, past);
  } else {
    builder.setTimeout(300);
  }
  const tx = builder.build();
  if (opts.signWith) tx.sign(opts.signWith);
  return tx.toXDR();
}

function intent(envelope: string, overrides: Partial<PaymentIntent> = {}): PaymentIntent {
  return {
    idempotencyKey: "test-key-0000000001",
    network: "testnet",
    purpose: "payment",
    smartAccount,
    seller,
    token,
    amountStroops: AMOUNT,
    signedEnvelopeXdr: envelope,
    ...overrides,
  };
}

const inspect = (i: PaymentIntent) =>
  inspectEnvelope(i, { relayerPublicKey: relayer.publicKey() });

describe("payment intent validation", () => {
  it("accepts a well-formed testnet intent", () => {
    const result = validatePaymentIntent(intent(sorobanEnvelope()));
    expect(result.ok).toBe(true);
  });
  it("rejects public network, zero/float/over-cap amounts, bad keys", () => {
    const base = intent(sorobanEnvelope());
    for (const bad of [
      { ...base, network: "public" },
      { ...base, amountStroops: "0" },
      { ...base, amountStroops: "1.5" },
      { ...base, amountStroops: "1000000001" },
      { ...base, idempotencyKey: "short" },
      { ...base, smartAccount: seller },
      { ...base, expectedRefusalCode: 4108 },
      { ...base, purpose: "recorded_refusal", expectedRefusalCode: 9999 },
      { ...base, extraField: "nope" },
    ]) {
      expect(validatePaymentIntent(bad).ok).toBe(false);
    }
  });
});

describe("envelope guard: soroban invoke", () => {
  it("accepts relayer-sourced invoke with pre-signed smart-account auth", () => {
    const result = inspect(intent(sorobanEnvelope()));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.summary.kind).toBe("soroban_invoke");
      expect(result.summary.feePayer).toBe(relayer.publicKey());
      expect(result.summary.transfer).toEqual({
        from: smartAccount,
        to: seller,
        token,
        amountStroops: AMOUNT,
      });
      expect(result.summary.authAddresses).toEqual([smartAccount]);
      expect(result.summary.relayerSignaturePending).toBe(true);
      expect(result.summary.txHash).toMatch(/^[0-9a-f]{64}$/);
    }
  });
  it("rejects when fee payer/source is not the relayer", () => {
    const result = inspect(intent(sorobanEnvelope({ source: Keypair.random() })));
    expect(result).toMatchObject({ ok: false, code: "fee_payer_mismatch" });
  });
  it("rejects classic ops that would spend relayer principal", () => {
    const result = inspect(intent(sorobanEnvelope({ classic: true })));
    expect(result).toMatchObject({ ok: false, code: "relayer_principal_op" });
  });
  it("rejects auth addressed to the relayer or source-account credentials", () => {
    expect(
      inspect(intent(sorobanEnvelope({ auth: [authEntry({ address: relayer.publicKey() })] }))),
    ).toMatchObject({ ok: false, code: "relayer_auth_required" });
    expect(
      inspect(intent(sorobanEnvelope({ auth: [authEntry({ sourceAccount: true })] }))),
    ).toMatchObject({ ok: false, code: "relayer_auth_required" });
  });
  it("rejects unsigned or missing principal auth", () => {
    expect(
      inspect(intent(sorobanEnvelope({ auth: [authEntry({ signed: false })] }))),
    ).toMatchObject({ ok: false, code: "unsigned_principal_auth" });
    expect(inspect(intent(sorobanEnvelope({ auth: [] })))).toMatchObject({
      ok: false,
      code: "unsigned_principal_auth",
    });
  });
  it("rejects intent mismatch on amount and seller", () => {
    expect(inspect(intent(sorobanEnvelope(), { amountStroops: "2000000" }))).toMatchObject({
      ok: false,
      code: "intent_mismatch",
    });
    expect(
      inspect(intent(sorobanEnvelope(), { seller: Keypair.random().publicKey() })),
    ).toMatchObject({ ok: false, code: "intent_mismatch" });
  });
  it("accepts Austin's simulated fee and rejects above the calibrated cap", () => {
    // Live 2026-12-16 payment simulation assembled to 3,251,495 stroops;
    // the old 2,000,000 cap rejected it before submission.
    expect(MAX_FEE_STROOPS).toBe(5_000_000n);
    expect(feeWithinCap("3251495")).toBe(true);
    expect(feeWithinCap("5000000")).toBe(true);
    expect(feeWithinCap("5000001")).toBe(false);
    expect(inspect(intent(sorobanEnvelope({ fee: "3251495" })))).toMatchObject({
      ok: true,
    });
  });
  it("rejects over-cap fee, expired bounds, stranger signature, garbage XDR", () => {
    expect(inspect(intent(sorobanEnvelope({ fee: "5000001" })))).toMatchObject({
      ok: false,
      code: "fee_too_high",
    });
    expect(inspect(intent(sorobanEnvelope({ expired: true })))).toMatchObject({
      ok: false,
      code: "time_bounds_invalid",
    });
    expect(
      inspect(intent(sorobanEnvelope({ signWith: Keypair.random() }))),
    ).toMatchObject({ ok: false, code: "unknown_signer" });
    expect(inspect(intent(Buffer.from("not xdr at all........").toString("base64")))).toMatchObject({
      ok: false,
      code: "unparseable_envelope",
    });
  });
});

describe("envelope guard: fee bump", () => {
  function feeBumpEnvelope(opts: { feeSource?: Keypair; signInner?: boolean } = {}) {
    const innerSource = Keypair.random();
    const inner = new TransactionBuilder(new Account(innerSource.publicKey(), "7"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.payment({ destination: seller, asset: Asset.native(), amount: "0.1000000" }),
      )
      .setTimeout(300)
      .build();
    if (opts.signInner !== false) inner.sign(innerSource);
    const bump = TransactionBuilder.buildFeeBumpTransaction(
      opts.feeSource ?? relayer,
      "200000",
      inner,
      Networks.TESTNET,
    );
    return bump.toXDR();
  }
  it("accepts pre-signed inner tx with relayer as fee source only", () => {
    const result = inspect(intent(feeBumpEnvelope()));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.summary.kind).toBe("fee_bump");
      expect(result.summary.feePayer).toBe(relayer.publicKey());
      expect(result.summary.source).not.toBe(relayer.publicKey());
    }
  });
  it("rejects unsigned inner and non-relayer fee source", () => {
    expect(inspect(intent(feeBumpEnvelope({ signInner: false })))).toMatchObject({
      ok: false,
      code: "inner_unsigned",
    });
    expect(
      inspect(intent(feeBumpEnvelope({ feeSource: Keypair.random() }))),
    ).toMatchObject({ ok: false, code: "fee_payer_mismatch" });
  });
});
