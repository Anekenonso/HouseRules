/**
 * Single source of truth for Stellar network selection.
 *
 * Default remains testnet so merging this code never flips a live
 * deployment by itself. Mainnet is selected only by explicitly setting
 * NEXT_PUBLIC_STELLAR_NETWORK=public (the exact value the copy label
 * gate in src/lib/network-labels.ts keys on; "mainnet" is accepted as
 * an alias here but must not be used in deployment env) together with the
 * mainnet contract addresses below. If any mainnet contract is missing,
 * chain actions fail closed with the missing env names — they never
 * fall back to testnet contracts on mainnet (or vice versa).
 *
 * RPC/Horizon are provider-configurable per network. An endpoint that
 * plainly belongs to the other network is a configuration error, not
 * something to silently relay through.
 */
import { Networks } from "@stellar/stellar-sdk";

export type StellarNetworkName = "testnet" | "mainnet";

/** Hard caps (Austin-approved mainnet guardrails; apply on both networks). */
export const CAPS = {
  /** Max single payment: 20 USDC (7-decimal stroops). */
  maxPaymentStroops: 200_000_000n,
  /** Tester household daily-cap guidance: 2–5 USDC/day. */
  householdCapGuidanceStroops: { min: 20_000_000n, max: 50_000_000n },
  /** Max fee per envelope: 0.5 XLM. */
  maxFeeStroops: 5_000_000n,
  /** Relayer daily ceiling: 20 XLM of reserved fees, 100 submissions. */
  relayerDailyFeeBudgetStroops: 200_000_000n,
  relayerDailyMaxSubmissions: 100,
  /** Sponsor creates a seller claim account with exactly 2 XLM. */
  sellerClaimStartingBalanceXlm: "2",
} as const;

export interface NetworkContracts {
  accountWasmHash: string | null;
  recipientGuard: string | null;
  spendingLimit: string | null;
  webauthnVerifier: string | null;
  ed25519Verifier: string | null;
}

export type RequiredNetworkContracts = {
  [K in keyof NetworkContracts]: string;
};

export interface StellarNetworkConfig {
  name: StellarNetworkName;
  label: "testnet" | "mainnet";
  passphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  explorerBase: string;
  usdcIssuer: string;
  usdcSac: string;
  contracts: NetworkContracts;
  ownerRuleId: 0;
  spenderRuleId: 1;
  periodLedgers: 17280;
  validForLedgers: 172800;
}

const TESTNET_CONTRACTS: NetworkContracts = {
  accountWasmHash:
    "f433bcddac259064a0af1288ebb12cbbc87c07eaeb5a4dcc9796f58c6a466cf3",
  recipientGuard: "CB35EQNL2TBNADVRKGUQC7UD35DAGKBALCNAVWVI756WK3KT5ZHD54CB",
  spendingLimit: "CCC4SB7Q64CR6UBKZ2VW4BQCPZJBER6CZONRMBNVHX6DP2LVUJ3AJZ3Q",
  webauthnVerifier: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  ed25519Verifier: "CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4",
};

const CONTRACT_ENV: Record<keyof NetworkContracts, string> = {
  accountWasmHash: "NEXT_PUBLIC_SMART_ACCOUNT_WASM_HASH",
  recipientGuard: "NEXT_PUBLIC_RECIPIENT_GUARD_ADDRESS",
  spendingLimit: "NEXT_PUBLIC_SPENDING_LIMIT_POLICY_ADDRESS",
  webauthnVerifier: "NEXT_PUBLIC_WEBAUTHN_VERIFIER_ADDRESS",
  ed25519Verifier: "NEXT_PUBLIC_ED25519_VERIFIER_ADDRESS",
};

export type NetworkEnv = Record<string, string | undefined>;

/** Literal NEXT_PUBLIC_* reads so Next.js can inline them client-side. */
function defaultEnv(): NetworkEnv {
  return {
    NEXT_PUBLIC_STELLAR_NETWORK: process.env.NEXT_PUBLIC_STELLAR_NETWORK,
    NEXT_PUBLIC_STELLAR_RPC_URL: process.env.NEXT_PUBLIC_STELLAR_RPC_URL,
    STELLAR_RPC_URL: process.env.STELLAR_RPC_URL,
    STELLAR_HORIZON_URL: process.env.STELLAR_HORIZON_URL,
    NEXT_PUBLIC_USDC_SAC_ADDRESS: process.env.NEXT_PUBLIC_USDC_SAC_ADDRESS,
    NEXT_PUBLIC_SMART_ACCOUNT_WASM_HASH:
      process.env.NEXT_PUBLIC_SMART_ACCOUNT_WASM_HASH,
    NEXT_PUBLIC_RECIPIENT_GUARD_ADDRESS:
      process.env.NEXT_PUBLIC_RECIPIENT_GUARD_ADDRESS,
    NEXT_PUBLIC_SPENDING_LIMIT_POLICY_ADDRESS:
      process.env.NEXT_PUBLIC_SPENDING_LIMIT_POLICY_ADDRESS,
    NEXT_PUBLIC_WEBAUTHN_VERIFIER_ADDRESS:
      process.env.NEXT_PUBLIC_WEBAUTHN_VERIFIER_ADDRESS,
    NEXT_PUBLIC_ED25519_VERIFIER_ADDRESS:
      process.env.NEXT_PUBLIC_ED25519_VERIFIER_ADDRESS,
  };
}

export function parseNetworkName(
  raw: string | undefined,
): StellarNetworkName {
  const value = raw?.trim().toLowerCase();
  if (!value || value === "testnet") return "testnet";
  if (value === "mainnet" || value === "public") return "mainnet";
  throw new Error(
    `NEXT_PUBLIC_STELLAR_NETWORK must be testnet or public, got "${raw}"`,
  );
}

function endpointMismatch(name: StellarNetworkName, url: string): boolean {
  const lower = url.toLowerCase();
  const looksTestnet = lower.includes("testnet");
  const looksMainnet =
    lower.includes("mainnet") ||
    /(^|\/\/)(horizon|soroban)\.stellar\.org/.test(lower);
  return name === "mainnet" ? looksTestnet : looksMainnet;
}

export function resolveNetwork(
  env: NetworkEnv = defaultEnv(),
): StellarNetworkConfig {
  const name = parseNetworkName(env.NEXT_PUBLIC_STELLAR_NETWORK);
  const rpcUrl =
    env.STELLAR_RPC_URL?.trim() ||
    env.NEXT_PUBLIC_STELLAR_RPC_URL?.trim() ||
    (name === "mainnet"
      ? "https://mainnet.sorobanrpc.com"
      : "https://soroban-testnet.stellar.org");
  const horizonUrl =
    env.STELLAR_HORIZON_URL?.trim() ||
    (name === "mainnet"
      ? "https://horizon.stellar.org"
      : "https://horizon-testnet.stellar.org");
  for (const [label, url] of [
    ["RPC", rpcUrl],
    ["Horizon", horizonUrl],
  ] as const) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error(`${label} URL is not a valid URL: ${url}`);
    }
    if (parsed.protocol !== "https:") {
      throw new Error(`${label} URL must be https: ${url}`);
    }
    if (endpointMismatch(name, url)) {
      throw new Error(
        `${label} URL ${url} does not belong to ${name}; refusing to mix networks`,
      );
    }
  }
  const contracts: NetworkContracts =
    name === "testnet"
      ? { ...TESTNET_CONTRACTS }
      : {
          accountWasmHash: env[CONTRACT_ENV.accountWasmHash]?.trim() || null,
          recipientGuard: env[CONTRACT_ENV.recipientGuard]?.trim() || null,
          spendingLimit: env[CONTRACT_ENV.spendingLimit]?.trim() || null,
          webauthnVerifier: env[CONTRACT_ENV.webauthnVerifier]?.trim() || null,
          ed25519Verifier: env[CONTRACT_ENV.ed25519Verifier]?.trim() || null,
        };
  return {
    name,
    label: name,
    passphrase: name === "mainnet" ? Networks.PUBLIC : Networks.TESTNET,
    rpcUrl,
    horizonUrl,
    explorerBase: `https://stellar.expert/explorer/${
      name === "mainnet" ? "public" : "testnet"
    }`,
    usdcIssuer:
      name === "mainnet"
        ? "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"
        : "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    usdcSac:
      name === "mainnet"
        ? "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75"
        : env.NEXT_PUBLIC_USDC_SAC_ADDRESS?.trim() ||
          "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    contracts,
    ownerRuleId: 0,
    spenderRuleId: 1,
    periodLedgers: 17280,
    validForLedgers: 172800,
  };
}

let cached: StellarNetworkConfig | null = null;
export function activeNetwork(): StellarNetworkConfig {
  cached ??= resolveNetwork();
  return cached;
}

/** Test hook: forget the cached config after env changes. */
export function resetActiveNetworkCache(): void {
  cached = null;
}

export function passphraseFor(name: StellarNetworkName): string {
  return name === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
}

export function explorerBaseFor(name: StellarNetworkName): string {
  return `https://stellar.expert/explorer/${name === "mainnet" ? "public" : "testnet"}`;
}

/**
 * Fail closed before any chain action when the selected network's
 * contracts are not all configured (mainnet, until Austin approves the
 * deployed verifier/guard/policy addresses).
 */
export function requireContracts(
  config: StellarNetworkConfig = activeNetwork(),
): RequiredNetworkContracts {
  const missing = (Object.keys(CONTRACT_ENV) as Array<keyof NetworkContracts>)
    .filter((key) => !config.contracts[key])
    .map((key) => CONTRACT_ENV[key]);
  if (missing.length > 0) {
    throw new Error(
      `${config.name} contracts are not configured yet; set ${missing.join(", ")} ` +
        `to the approved ${config.name} deployments before any chain action`,
    );
  }
  return config.contracts as RequiredNetworkContracts;
}

/**
 * Payer-funded household deposit instructions. The sponsor never funds
 * households or holds a USDC float: the payer sends their own USDC to
 * the household smart account from their own wallet/exchange.
 */
export function payerDepositInstructions(
  smartAccount: string,
  config: StellarNetworkConfig = activeNetwork(),
) {
  return {
    network: config.name,
    depositAddress: smartAccount,
    assetCode: "USDC",
    assetIssuer: config.usdcIssuer,
    usdcSac: config.usdcSac,
    suggestedDailyCapUsdc: "2-5",
    maxPaymentUsdc: "20",
    note:
      `Send ${config.name} USDC from your own wallet to this household ` +
      `address. HouseRules never holds your USDC float; the sponsor only ` +
      `creates seller claim accounts (${CAPS.sellerClaimStartingBalanceXlm} XLM each).`,
  };
}
