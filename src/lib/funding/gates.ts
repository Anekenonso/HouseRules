/**
 * Gated funding legs: CCTP USDC-in and VTpass biller.
 *
 * Both are labelled gate paths only. Nothing here moves money, quotes a
 * live rate, or claims delivery:
 * - CCTP into Stellar is SELF-RELAYED (poll Iris attestation, then
 *   submit the Stellar mint call). Circle Forwarding does not deliver
 *   to Stellar and must never be promised. Live fee/timing/landed
 *   amount are UNVERIFIED until a measured testnet transfer is archived.
 * - VTpass biller value lands on the named reference through a
 *   third-party VTU balance, labelled per row. It stays behind the
 *   gate decision, Austin's funded float, and live solo KYC — all
 *   UNVERIFIED. A biller row never proves HouseRules paid the biller
 *   directly.
 *
 * Status is derived from configuration presence only; "configured"
 * never means "verified".
 */

export interface FundingLegStatus {
  leg: "stellar_usdc" | "cctp_usdc_in" | "vtpass_biller";
  state: "live_testnet" | "gated_unverified" | "not_configured";
  label: string;
  /** What must happen before this leg may be claimed as working. */
  gate: string;
}

export function fundingLegStatuses(
  env: Record<string, string | undefined> = process.env,
): FundingLegStatus[] {
  const cctpConfigured = Boolean(env.CCTP_IRIS_API_URL?.trim());
  const vtpassConfigured = Boolean(
    env.VTPASS_API_KEY?.trim() &&
      env.VTPASS_PUBLIC_KEY?.trim() &&
      env.VTPASS_SECRET_KEY?.trim(),
  );
  return [
    {
      leg: "stellar_usdc",
      state: "live_testnet",
      label:
        "USDC already on Stellar testnet: funding path proven in spike evidence (docs/USDC-BYPASS-EVIDENCE.md).",
      gate: "Mainnet dust rehearsal after the Austin gate (roster/domain/phone/exit).",
    },
    {
      leg: "cctp_usdc_in",
      state: cctpConfigured ? "gated_unverified" : "not_configured",
      label:
        "CCTP USDC-in is self-relayed into Stellar (domain 27); Circle Forwarding does not deliver to Stellar. Live fee, timing, and landed amount UNVERIFIED — no quote is shown until measured.",
      gate: "Measured testnet CCTP transfer archived with fee/timing/landed amount + Iris auth verified from official docs.",
    },
    {
      leg: "vtpass_biller",
      state: vtpassConfigured ? "gated_unverified" : "not_configured",
      label:
        "Biller leg is gated: value would land on the named reference through a third-party VTU balance, labelled per row. Not live; no biller claim is made.",
      gate: "Gate decision in/out + Austin VTpass account/float + live solo KYC/funding verified + one labelled downstream row archived.",
    },
  ];
}
