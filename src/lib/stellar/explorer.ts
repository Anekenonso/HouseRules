/**
 * Stellar explorer URLs, per network. Archived testnet rows keep
 * testnet links even on a mainnet deployment: callers pass the row's
 * network explicitly; the default is the active network. A hash proves
 * a transaction was submitted (and whether it succeeded or was refused
 * on-chain); it does not prove naira landed in a bank/OPay account.
 */
import { StrKey } from "@stellar/stellar-sdk";
import {
  activeNetwork,
  explorerBaseFor,
  type StellarNetworkName,
} from "./network";

const TX_HASH_RE = /^[0-9a-fA-F]{64}$/;

export function isTxHash(value: unknown): value is string {
  return typeof value === "string" && TX_HASH_RE.test(value.trim());
}

export function normalizeTxHash(value: unknown): string | null {
  return isTxHash(value) ? value.trim().toLowerCase() : null;
}

export function explorerTxUrl(
  hash: string,
  network: StellarNetworkName = activeNetwork().name,
): string {
  const normalized = normalizeTxHash(hash);
  if (!normalized) throw new TypeError("tx hash must be 64 hex characters");
  return `${explorerBaseFor(network)}/tx/${normalized}`;
}

export function explorerTxUrlOrNull(
  hash: string | null | undefined,
  network: StellarNetworkName = activeNetwork().name,
): string | null {
  const normalized = normalizeTxHash(hash ?? "");
  return normalized ? `${explorerBaseFor(network)}/tx/${normalized}` : null;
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

export function explorerAccountUrl(
  address: string,
  network: StellarNetworkName = activeNetwork().name,
): string {
  if (!isStellarAccountAddress(address) && !isContractAddress(address)) {
    throw new TypeError("address must be a valid Stellar G/M/C address");
  }
  return `${explorerBaseFor(network)}/account/${address}`;
}

export function explorerContractUrl(
  contractId: string,
  network: StellarNetworkName = activeNetwork().name,
): string {
  if (!isContractAddress(contractId)) {
    throw new TypeError("contract id must be a valid C address");
  }
  return `${explorerBaseFor(network)}/contract/${contractId}`;
}

/** Short display form, e.g. 040a00711567\u2026e1dd2. Display only, never a key. */
export function shortTxHash(hash: string): string {
  const normalized = normalizeTxHash(hash);
  if (!normalized) throw new TypeError("tx hash must be 64 hex characters");
  return `${normalized.slice(0, 12)}\u2026${normalized.slice(-5)}`;
}
