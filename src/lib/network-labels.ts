/**
 * Honest network labels — the single place copy flips at mainnet.
 *
 * Fail-safe: only NEXT_PUBLIC_STELLAR_NETWORK="public" (set as part of
 * the mainnet migration, once mainnet is actually live) produces
 * real-money wording. Unset, "testnet", or anything else keeps the
 * test-preview wording, so the app can never claim real money early.
 * Archived testnet proof rows keep their own testnet labels and
 * explorer links; they do not flip with this module.
 */
export interface NetworkLabels {
  isMainnet: boolean;
  /** Header badge on real-app routes. */
  badge: string;
  /** Badge on the clearly separated guided-example surface. */
  demoBadge: string;
  statusHeading: string;
  statusBody: string;
  /** Money waiting for a seller is not bank naira — true on both networks. */
  sellerMoneyHonesty: string;
  sellerExit: string;
  metadataSuffix: string;
}

const SELLER_EXIT =
  "The seller bears the Blink exit fee and HouseRules adds none; the exact net they receive is shown before they confirm. We only recommend simple-KYC withdrawal apps — the seller does their own setup and KYC inside that app.";

export function labelsForNetwork(network: string | undefined | null): NetworkLabels {
  if (network === "public") {
    return {
      isMainnet: true,
      badge: "Live · real money",
      demoBadge: "Guided example · no real money",
      statusHeading: "Live, with the same rules",
      statusBody:
        "HouseRules is live with real money. Approved payments go through; unapproved, over-cap, paused and revoked payments are refused by the account itself, with public receipts saved.",
      sellerMoneyHonesty:
        "Money waiting for a seller is dollars in their HouseRules balance — not naira in a bank or OPay account until they cash out.",
      sellerExit: SELLER_EXIT,
      metadataSuffix: "Live with real money.",
    };
  }
  return {
    isMainnet: false,
    badge: "Test preview · no real money",
    demoBadge: "Guided example · no real money",
    statusHeading: "Test preview today, plainly marked",
    statusBody:
      "This is a test preview. No real money has moved through the live app yet; the rules, receipts and refusals are real checks with test value. Real-money wording switches on only when the mainnet migration is live.",
    sellerMoneyHonesty:
      "Money waiting for a seller is in test dollars — not naira in a bank or OPay account. Partner bank payout is pending and is not live.",
    sellerExit: SELLER_EXIT,
    metadataSuffix: "Test preview; no real money.",
  };
}

export const NETWORK_LABELS = labelsForNetwork(
  process.env.NEXT_PUBLIC_STELLAR_NETWORK,
);
export const IS_MAINNET = NETWORK_LABELS.isMainnet;
