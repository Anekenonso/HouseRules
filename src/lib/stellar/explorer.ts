/**
 * Stellar explorer URLs. Phase 1 is TESTNET ONLY: these helpers never
 * produce a public-network URL, and they refuse malformed hashes instead
 * of linking to a guess. A hash proves a transaction was submitted (and
 * whether it succeeded or was refused on-chain); it does not prove
 * naira landed in a bank/OPay account.
 */
import { StrKey } from "@stellar/stellar-sdk";

export const TESTNET_EXPLORER_BASE = "https://stellar.expert/explorer/testnet";

const TX_HASH_RE = /^[0-9a-fA-F]{64}$/;

export function isTxHash(value: unknown): value is string {
  return typeof value === "string" && TX_HASH_RE.test(value.trim());
}

/** Lower-cased hash, or null when the value is not a 64-hex tx hash. */
export function normalizeTxHash(value: unknown): string | null {
  return isTxHash(value) ? value.trim().toLowerCase() : null;
}

export function explorerTxUrl(hash: string): string {
  const normalized = normalizeTxHash(hash);
  if (!normalized) throw new TypeError("tx hash must be 64 hex characters");
  return `${TESTNET_EXPLORER_BASE}/tx/${normalized}`;
}

/** Null-safe variant for proof rows: simulated rows have no hash, no URL. */
export function explorerTxUrlOrNull(hash: string | null | undefined): string | null {
  const normalized = normalizeTxHash(hash ?? "");
  return normalized ? `${TESTNET_EXPLORER_BASE}/tx/${normalized}` : null;
}

export function isStellarAccountAddress(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (StrKey.isValidEd25519PublicKey(value) ||
      StrKey.isValidMed25519PublicKey(value))
  );
}

export function isContractAddress(value: unknown): value is string {
  return typeof value === "string" && StrKey.isValidContract(value);
}

export function explorerAccountUrl(address: string): string {
  if (!isStellarAccountAddress(address) && !isContractAddress(address)) {
    throw new TypeError("address must be a valid Stellar G/M/C address");
  }
  return `${TESTNET_EXPLORER_BASE}/account/${address}`;
}

export function explorerContractUrl(contractId: string): string {
  if (!isContractAddress(contractId)) {
    throw new TypeError("contract id must be a valid C address");
  }
  return `${TESTNET_EXPLORER_BASE}/contract/${contractId}`;
}

/** Short display form, e.g. 040a00711567…e1dd2. Display only, never a key. */
export function shortTxHash(hash: string): string {
  const normalized = normalizeTxHash(hash);
  if (!normalized) throw new TypeError("tx hash must be 64 hex characters");
  return `${normalized.slice(0, 12)}…${normalized.slice(-5)}`;
}
