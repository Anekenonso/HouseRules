/** Labelled demo figures only. Never present as live results. */
export const DEMO = {
  label: "Demo \u00b7 testnet preview \u00b7 no real money",
  payer: { name: "Ada (payer)", balanceKobo: 4_500_000, balanceUsdCents: 3_000, capKobo: 1_500_000, spentKobo: 620_000 },
  spender: { name: "Chidi, 19", status: "Active" },
  sellers: [
    { id: "adaeze", name: "Adaeze Fabrics", detail: "Digital seller \u00b7 claim balance", approved: true },
    { id: "quickdata", name: "QuickData (airtime/data)", detail: "Biller \u00b7 labelled downstream leg", approved: true },
    { id: "unknown", name: "Unlisted seller", detail: "Not approved by payer", approved: false },
  ],
  sellerClaim: { grossKobo: 1_000_000, feeKobo: 20_000 },
  pricing: [
    { id: "family", name: "Family", priceKobo: 150_000, note: "per month, paid by the payer", features: ["1 spender to start", "Approved sellers + rolling cap", "Instant pause / revoke", "Public proof receipts"] },
    { id: "business", name: "Business", priceKobo: 500_000, note: "per month per business, paid by the payer", features: ["About 3 spenders included", "Household staff / SME runner", "Approved sellers + rolling cap", "Public proof receipts"] },
  ],
} as const;
