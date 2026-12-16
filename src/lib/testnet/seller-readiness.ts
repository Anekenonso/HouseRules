/** Seller claim readiness: USDC trustline, dedupe, plain chain errors. */
import { TESTNET } from "./constants";

export interface SellerLike {
  id: string;
  displayName: string;
  status: string;
  claimAddress?: string | null;
  trustlineReady?: boolean | null;
}

export function normalizeSellerName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * One row per seller. An enrolled/approved claim row wins over a later
 * duplicate cooling invite for the same name; identical claim addresses
 * also collapse. This repairs display for households already created
 * with a duplicate seller invite, without deleting DB history.
 */
export function dedupeSellers<T extends SellerLike>(sellers: T[]): T[] {
  const byKey = new Map<string, T>();
  const rank = (seller: T) =>
    (seller.status === "approved" ? 4 : seller.status === "cooling" ? 1 : 2) +
    (seller.claimAddress ? 2 : 0);
  for (const seller of sellers) {
    const key = seller.claimAddress
      ? `claim:${seller.claimAddress}`
      : `name:${normalizeSellerName(seller.displayName)}`;
    const nameKey = `name:${normalizeSellerName(seller.displayName)}`;
    const existing = byKey.get(key) ?? byKey.get(nameKey);
    if (!existing || rank(seller) > rank(existing)) {
      if (existing) {
        for (const [k, v] of byKey) if (v === existing) byKey.delete(k);
      }
      byKey.set(key, seller);
      byKey.set(nameKey, seller);
    }
  }
  return [...new Set(byKey.values())];
}

export function hasUsdcTrustline(
  balances: Array<{ asset_code?: string; asset_issuer?: string }> | undefined,
): boolean {
  return Boolean(
    balances?.some(
      (balance) =>
        balance.asset_code === "USDC" && balance.asset_issuer === TESTNET.usdcIssuer,
    ),
  );
}

/** Live Horizon check. Null means the read itself failed; do not guess. */
export async function sellerTrustlineReady(
  claimAddress: string | null | undefined,
): Promise<boolean | null> {
  if (!claimAddress) return false;
  try {
    const response = await fetch(`${TESTNET.horizonUrl}/accounts/${claimAddress}`, {
      cache: "no-store",
    });
    if (response.status === 404) return false;
    if (!response.ok) return null;
    const account = (await response.json()) as {
      balances?: Array<{ asset_code?: string; asset_issuer?: string }>;
    };
    return hasUsdcTrustline(account.balances);
  } catch {
    return null;
  }
}

export const TRUSTLINE_NEXT_STEP =
  "Seller cannot receive testnet USDC yet: switch to seller, enter the seller PIN, tap “Sign USDC trustline with PIN”, then switch back to spender and pay again. No payment was made.";

export function plainChainError(message: string): string {
  if (
    /Error\(Contract, #13\)|trustline entry is missing/i.test(message)
  ) {
    return TRUSTLINE_NEXT_STEP;
  }
  return message;
}
