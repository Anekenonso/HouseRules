/**
 * Active-network facade for the household flow. All network-specific
 * values (passphrase, RPC/Horizon, USDC issuer/SAC, contracts, caps)
 * come from src/lib/stellar/network.ts — nothing here is testnet-only.
 * The directory name is legacy; /household is the canonical route and
 * /testnet keeps working for existing links (passkey RP ID is the
 * domain houserules-pay.vercel.app, unaffected by path).
 */
import { activeNetwork, CAPS, requireContracts } from "@/lib/stellar/network";

const config = activeNetwork();

export const NETWORK = {
  ...config,
  caps: CAPS,
} as const;

/** Approved contracts for the active network; throws if unconfigured. */
export function contracts() {
  return requireContracts(config);
}

export type SignerKind = "passkey" | "pin-ed25519";

export interface SignerIdentity {
  kind: SignerKind;
  /** base64url public key: 65-byte P-256 (passkey) or 32-byte Ed25519. */
  publicKey: string;
  /** base64url credential id, passkey only. */
  credentialId?: string;
}
