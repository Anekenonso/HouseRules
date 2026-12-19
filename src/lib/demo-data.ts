/**
 * Labelled demo figures only — never present as live results.
 *
 * Everything here is sample data for the mobile-first demo / testnet
 * preview. Simulated payments and refusals built from these figures
 * have no transaction hash. The only real hashes in the UI are the
 * archived testnet-spike rows in {@link ARCHIVED_PROOF}, labelled as
 * such wherever they appear.
 */

export type SellerKind = "claim" | "biller" | "unknown";
export type SellerStatus = "approved" | "cooling" | "requested" | "unapproved";

export interface DemoSellerSeed {
  id: string;
  name: string;
  detail: string;
  kind: SellerKind;
  status: SellerStatus;
  /** Cap on the first payment after cooling completes (kobo), if any. */
  firstPaymentCapKobo?: number;
}

export const DEMO = {
  label: "Example · no real money",
  /** Demo-only reference rate for quotes: ₦1,500 ≈ $1. Not a live FX quote. */
  demoNairaPerUsd: 1500,
  payer: {
    name: "Ada (payer)",
    balanceKobo: 4_500_000, // ₦45,000 set aside (≈ $30 at the demo rate)
    capKobo: 1_500_000, // ₦15,000 rolling cap
    spentKobo: 620_000, // ₦6,200 already spent in the rolling window
    windowLabel: "rolling 7 days",
  },
  spender: { name: "Chidi, 19" },
  sellers: [
    { id: "adaeze", name: "Adaeze Fabrics", detail: "Digital seller · HouseRules balance", kind: "claim", status: "approved" },
    { id: "quickdata", name: "QuickData (airtime/data)", detail: "Biller · airtime/data top-up", kind: "biller", status: "approved" },
    { id: "unknown", name: "Unlisted seller", detail: "Not approved by payer", kind: "unknown", status: "unapproved" },
  ] as DemoSellerSeed[],
  /** New sellers: 24h cooling, then a small first-payment cap. */
  newSeller: { coolingLabel: "24h waiting period", firstPaymentCapKobo: 100_000 },
  sellerClaim: {
    grossKobo: 1_000_000, // ₦10,000 example seller balance
    /** Flat demo cash-out fee borne by the seller; HouseRules adds none. */
    demoExitFeeKobo: 20_000, // ₦200 → exact net ₦9,800 on the full balance
    payments: [
      { id: "seed-1", label: "Adaeze Fabrics · fabric order", amountKobo: 245_000, at: "Example" },
      { id: "seed-2", label: "Family order · delivery", amountKobo: 755_000, at: "Example" },
    ],
  },
  pricing: [
    {
      id: "family",
      name: "Family",
      priceKobo: 150_000, // ₦1,500/month
      note: "Paid by the payer",
      features: ["1 spender to start", "Approved sellers + rolling cap", "Instant pause / revoke", "Public proof receipts"],
    },
    {
      id: "business",
      name: "Business",
      priceKobo: 500_000, // ₦5,000/month
      note: "Per business, paid by the payer",
      features: ["3 spenders included", "Household staff / SME runner", "Approved sellers + rolling cap", "Public proof receipts"],
    },
  ],
} as const;

/**
 * Archived evidence from the testnet spike (docs/SPIKE-EVIDENCE.md).
 * Real Stellar testnet transactions — testnet XLM, no real money, not
 * tester or mainnet proof. A failed hash proves the submitted payment
 * was refused and balances were unchanged; it does not by itself
 * prove the refusal reason.
 */
export const ARCHIVED_PROOF = [
  {
    id: "spike-approved",
    label: "Approved seller paid",
    detail: "Spender paid the approved seller 1 XLM on testnet — succeeded.",
    outcome: "approved" as const,
    hash: "58334b716192ff839556bfbb99f3f3900bd0f83e951903906f5dfb73586ab6e6",
  },
  {
    id: "spike-unapproved",
    label: "Unapproved seller refused",
    detail: "Spender tried to pay an unapproved seller 1 XLM — submitted and failed, balances unchanged.",
    outcome: "refused" as const,
    hash: "56a50de5eee799e0f40e9c617f69f9b89a3069cd78b6d61df72d9bce942a88c6",
  },
  {
    id: "spike-over-cap",
    label: "Over-cap payment refused",
    detail: "Spender tried 5 XLM with 1 XLM already spent against a 5 XLM cap — submitted and failed, balances unchanged.",
    outcome: "refused" as const,
    hash: "f1bb4a7088b18538480fad9169d113aa3d40c0a848c56d26e1816f70020c867e",
  },
  {
    id: "spike-paused",
    label: "Pay while paused",
    detail: "Spender tried to pay while paused — refused (3016), balances unchanged.",
    outcome: "refused" as const,
    hash: "2b97cbbb360844b37f6242bdae47011df64550586a9e4c30f21e14036631226f",
  },
  {
    id: "spike-revoked",
    label: "Pay after revoke",
    detail: "Spender tried to pay after revoke — refused (3000), balances unchanged.",
    outcome: "refused" as const,
    hash: "c5ea9e6b9420b63493a3795d26786c8706e28ce3e708205427418d81f814df9b",
  },
] as const;

/**
 * Archived spike rows are testnet forever, even on a mainnet
 * deployment — their links always point at the testnet explorer.
 * Live rows carry their own network-derived explorerUrl from the API.
 */
export function explorerTxUrl(hash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}
