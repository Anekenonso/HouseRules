/** Refusal-probe plan: fixed amounts so typed payment amount never leaks in. */
export type RefusalProbe = "unapproved" | "over-cap";

/** 0.1 testnet USDC — small, within any sane cap, guard must refuse on seller. */
export const UNAPPROVED_PROBE_STROOPS = 1_000_000n;
/** Over-cap probe exceeds the daily cap by exactly 0.1 testnet USDC. */
export const OVER_CAP_EXCESS_STROOPS = 1_000_000n;

export const PROBE_REFUSAL_CODE: Record<RefusalProbe, number> = {
  unapproved: 4108,
  "over-cap": 3221,
};

export function probeAmountStroops(probe: RefusalProbe, capStroops: bigint): bigint {
  return probe === "unapproved"
    ? UNAPPROVED_PROBE_STROOPS
    : capStroops + OVER_CAP_EXCESS_STROOPS;
}

/**
 * Validate a probe request server-side. Returns a plain error or null.
 * The unapproved probe must pay the controlled, trustline-ready sponsor
 * account (never an approved seller, never the relayer — the relayer has
 * no USDC trustline, so it died with Contract #13 before reaching the
 * recipient guard). It bypasses the approved-seller trustline gate.
 */
export function probeRequestError(args: {
  probe: RefusalProbe;
  sellerId?: string;
  destination?: string;
  amountStroops: bigint;
  capStroops: bigint;
  probeDestination: string | null;
  sellerApproved: boolean;
}): string | null {
  if (args.amountStroops !== probeAmountStroops(args.probe, args.capStroops)) {
    return args.probe === "unapproved"
      ? "unapproved check always tries 0.1 testnet USDC — the typed amount is ignored"
      : "over-cap check always tries the daily cap plus 0.1 testnet USDC — the typed amount is ignored";
  }
  if (args.probe === "unapproved") {
    if (args.sellerId) return "unapproved check must not name an approved seller";
    if (!args.probeDestination || args.destination !== args.probeDestination) {
      return "unapproved check must pay the controlled test account, not a seller";
    }
    return null;
  }
  if (!args.sellerId || !args.sellerApproved) {
    return "over-cap check needs an approved seller";
  }
  return null;
}
