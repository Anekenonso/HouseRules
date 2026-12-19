import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  CAPS,
  payerDepositInstructions,
  parseNetworkName,
  requireContracts,
  resolveNetwork,
} from "@/lib/stellar/network";
import { MAX_FEE_STROOPS, MAX_PAYMENT_STROOPS, validatePaymentIntent } from "@/lib/stellar/payment";
import { toProofPageData, validateProofRow } from "@/lib/proof/archive";
import { pilotCodeValid } from "@/lib/security/pilot";

const HASH = "a".repeat(64);
const ACCOUNT = "CB35EQNL2TBNADVRKGUQC7UD35DAGKBALCNAVWVI756WK3KT5ZHD54CB";

describe("network config", () => {
  it("defaults to testnet; public selects mainnet with pinned USDC", () => {
    expect(resolveNetwork({}).name).toBe("testnet");
    const mainnet = resolveNetwork({ NEXT_PUBLIC_STELLAR_NETWORK: "public" });
    expect(mainnet.name).toBe("mainnet");
    expect(mainnet.usdcIssuer).toBe("GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN");
    expect(mainnet.usdcSac).toBe("CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75");
    expect(mainnet.horizonUrl).toBe("https://horizon.stellar.org");
    expect(mainnet.rpcUrl).toBe("https://mainnet.sorobanrpc.com");
    expect(mainnet.explorerBase).toContain("/public");
    expect(parseNetworkName("mainnet")).toBe("mainnet");
    expect(() => parseNetworkName("devnet")).toThrow();
  });
  it("RPC provider is configurable; cross-network endpoints refuse", () => {
    expect(
      resolveNetwork({
        NEXT_PUBLIC_STELLAR_NETWORK: "public",
        STELLAR_RPC_URL: "https://rpc.example.com",
      }).rpcUrl,
    ).toBe("https://rpc.example.com");
    expect(() =>
      resolveNetwork({
        NEXT_PUBLIC_STELLAR_NETWORK: "public",
        STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
      }),
    ).toThrow(/does not belong/);
  });
  it("mainnet contracts fail closed until approved addresses are set", () => {
    const mainnet = resolveNetwork({ NEXT_PUBLIC_STELLAR_NETWORK: "public" });
    expect(() => requireContracts(mainnet)).toThrow(/NEXT_PUBLIC_RECIPIENT_GUARD_ADDRESS/);
  });
  it("caps: 20 USDC payment, 0.5 XLM fee, 20 XLM/100 relayer, 2 XLM seller claim", () => {
    expect(MAX_PAYMENT_STROOPS).toBe(200_000_000n);
    expect(MAX_FEE_STROOPS).toBe(5_000_000n);
    expect(CAPS.relayerDailyFeeBudgetStroops).toBe(200_000_000n);
    expect(CAPS.relayerDailyMaxSubmissions).toBe(100);
    expect(CAPS.sellerClaimStartingBalanceXlm).toBe("2");
    expect(CAPS.householdCapGuidanceStroops).toEqual({ min: 20_000_000n, max: 50_000_000n });
  });
  it("payer deposit instructions never imply sponsor float", () => {
    const deposit = payerDepositInstructions(ACCOUNT, resolveNetwork({ NEXT_PUBLIC_STELLAR_NETWORK: "public" }));
    expect(deposit.depositAddress).toBe(ACCOUNT);
    expect(deposit.note).toContain("never holds your USDC float");
  });
});

describe("proof rows per network with disclosure", () => {
  const base = {
    id: "proof_mainnet_1",
    kind: "payment" as const,
    txHash: HASH,
    smartAccount: ACCOUNT,
    amountStroops: "20000000",
  };
  it("mainnet row validates with public explorer URL", () => {
    const result = validateProofRow({ ...base, network: "mainnet", fundingSource: "own", pairLabel: "pair-01" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.row.explorerUrl).toContain("/explorer/public/tx/");
      expect(result.row.fundingSource).toBe("own");
    }
  });
  it("seeded row without amount disclosure is rejected", () => {
    expect(validateProofRow({ ...base, network: "mainnet", fundingSource: "seeded" }).ok).toBe(false);
    expect(
      validateProofRow({ ...base, network: "mainnet", fundingSource: "seeded", seededAmountStroops: "50000000" }).ok,
    ).toBe(true);
  });
  it("seller-exit row requires gross/fee/exact-net + app, net = gross - fee", () => {
    const exit = { ...base, kind: "seller_exit" as const, network: "mainnet" as const };
    expect(validateProofRow(exit).ok).toBe(false);
    expect(
      validateProofRow({ ...exit, exitGrossKobo: 1_000_000, exitFeeKobo: 20_000, exitNetKobo: 980_000, exitApp: "Blink" }).ok,
    ).toBe(true);
    expect(
      validateProofRow({ ...exit, exitGrossKobo: 1_000_000, exitFeeKobo: 20_000, exitNetKobo: 990_000, exitApp: "Blink" }).ok,
    ).toBe(false);
  });
  it("page data filters the other network out of counts", () => {
    const mainnet = validateProofRow({ ...base, network: "mainnet" });
    const testnet = validateProofRow({ ...base, id: "proof_testnet_1", network: "testnet", txHash: "b".repeat(64) });
    if (!mainnet.ok || !testnet.ok) throw new Error("fixture invalid");
    const page = toProofPageData([mainnet.row, testnet.row], new Date(), "mainnet");
    expect(page.network).toBe("mainnet");
    expect(page.rows).toHaveLength(1);
    expect(page.summary.totalRows).toBe(1);
  });
});

describe("pilot gate + payment intent network", () => {
  it("pilot code validates against stored hashes only", () => {
    const env = {
      HOUSERULES_PILOT_CODES_SHA256: createHash("sha256").update("pilot-secret-1").digest("hex"),
    };
    expect(pilotCodeValid("pilot-secret-1", env)).toBe(true);
    expect(pilotCodeValid("wrong-code", env)).toBe(false);
    expect(pilotCodeValid(undefined, env)).toBe(false);
  });
  it("payment intent accepts mainnet and rejects >20 USDC", () => {
    const intent = {
      idempotencyKey: "key-mainnet-00001",
      network: "mainnet",
      smartAccount: ACCOUNT,
      seller: ACCOUNT,
      token: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
      amountStroops: "200000001",
      signedEnvelopeXdr: "A".repeat(64),
    };
    expect(validatePaymentIntent(intent).ok).toBe(false);
    expect(validatePaymentIntent({ ...intent, amountStroops: "200000000" }).ok).toBe(true);
  });
});
