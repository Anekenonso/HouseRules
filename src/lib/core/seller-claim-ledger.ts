/**
 * Seller claim balance ledger.
 *
 * A seller's claim balance is dollars (testnet USDC) in their own on-chain
 * claim address — never naira in a bank/OPay account, and the platform
 * cannot move it. This ledger is the app-side accounting mirror: credits
 * land only from confirmed on-chain payments (hash required), exits are
 * initiated by the seller, and the seller bears their own chosen exit fee.
 * HouseRules adds no exit fee and no percentage anywhere.
 *
 * Pure and immutable like the household machine; entries are idempotent
 * per entryId so a replayed confirmation cannot double-credit.
 */

import {
  CoreError,
  HOUSE_RULES_EXIT_FEE_KOBO,
  assertId,
  assertNonNegativeKobo,
  assertPositiveKobo,
  assertTxHash,
  isTxHash,
  parseTimeMs,
  type SellerId,
} from "./types";

export type ClaimEntryKind = "credit" | "exit";

export interface ClaimLedgerEntry {
  id: string;
  sellerId: SellerId;
  kind: ClaimEntryKind;
  /** Credit amount, or gross amount exited. */
  amountKobo: number;
  /** Exit only: the seller's own chosen exit fee (0 for credits). */
  feeKobo: number;
  /** Exit only: amountKobo - feeKobo, shown exact before confirm. */
  netKobo: number;
  /** Always 0 — kept explicit so no fee can creep in unnoticed. */
  houseRulesFeeKobo: 0;
  /**
   * Credits require the confirmed payment hash. Exits carry the exit
   * hash when the on-chain leg is submitted; null while a partner payout
   * leg is pending (labelled pending, never described as bank credit).
   */
  txHash: string | null;
  createdAt: string;
  note?: string;
}

export interface SellerClaimLedger {
  sellerId: SellerId;
  balanceKobo: number;
  totalCreditedKobo: number;
  totalExitedGrossKobo: number;
  totalExitFeesKobo: number;
  totalExitedNetKobo: number;
  entries: ClaimLedgerEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface ClaimLedgerChange {
  ledger: SellerClaimLedger;
  entry: ClaimLedgerEntry | null;
  duplicate: boolean;
}

export function createClaimLedger(input: { sellerId: SellerId; now: string }): SellerClaimLedger {
  assertId(input.sellerId, "sellerId");
  parseTimeMs(input.now);
  return {
    sellerId: input.sellerId,
    balanceKobo: 0,
    totalCreditedKobo: 0,
    totalExitedGrossKobo: 0,
    totalExitFeesKobo: 0,
    totalExitedNetKobo: 0,
    entries: [],
    createdAt: input.now,
    updatedAt: input.now,
  };
}

function clone(ledger: SellerClaimLedger): SellerClaimLedger {
  return { ...ledger, entries: ledger.entries.map((e) => ({ ...e })) };
}

/** Credit a confirmed payment into the claim balance. Hash required. */
export function creditClaim(
  ledger: SellerClaimLedger,
  input: { entryId: string; amountKobo: number; txHash: string; now: string; note?: string },
): ClaimLedgerChange {
  assertId(input.entryId, "entryId");
  assertPositiveKobo(input.amountKobo);
  assertTxHash(input.txHash);
  parseTimeMs(input.now);
  const existing = ledger.entries.find((e) => e.id === input.entryId);
  if (existing) {
    if (existing.kind !== "credit" || existing.amountKobo !== input.amountKobo) {
      throw new CoreError(
        "invalid_ledger_entry",
        "entryId already used for a different ledger entry",
      );
    }
    return { ledger: clone(ledger), entry: { ...existing }, duplicate: true };
  }
  const entry: ClaimLedgerEntry = {
    id: input.entryId,
    sellerId: ledger.sellerId,
    kind: "credit",
    amountKobo: input.amountKobo,
    feeKobo: 0,
    netKobo: input.amountKobo,
    houseRulesFeeKobo: HOUSE_RULES_EXIT_FEE_KOBO as 0,
    txHash: input.txHash,
    createdAt: input.now,
    ...(input.note ? { note: input.note } : {}),
  };
  const next = clone(ledger);
  next.entries.push(entry);
  next.balanceKobo += input.amountKobo;
  next.totalCreditedKobo += input.amountKobo;
  next.updatedAt = input.now;
  return { ledger: next, entry: { ...entry }, duplicate: false };
}

/**
 * Seller exits some or all of her balance. She bears the exit fee of the
 * route she chose; exact net = gross - fee, computed in integer kobo and
 * shown before they confirm. HouseRules fee is always 0.
 */
export function exitClaim(
  ledger: SellerClaimLedger,
  input: {
    entryId: string;
    grossKobo: number;
    feeKobo: number;
    txHash?: string | null;
    now: string;
    note?: string;
  },
): ClaimLedgerChange {
  assertId(input.entryId, "entryId");
  assertPositiveKobo(input.grossKobo, "grossKobo");
  assertNonNegativeKobo(input.feeKobo, "feeKobo");
  if (input.feeKobo >= input.grossKobo) {
    throw new CoreError("invalid_ledger_entry", "exit fee must be below the gross amount");
  }
  if (input.txHash !== undefined && input.txHash !== null) assertTxHash(input.txHash);
  parseTimeMs(input.now);
  const existing = ledger.entries.find((e) => e.id === input.entryId);
  if (existing) {
    if (
      existing.kind !== "exit" ||
      existing.amountKobo !== input.grossKobo ||
      existing.feeKobo !== input.feeKobo
    ) {
      throw new CoreError(
        "invalid_ledger_entry",
        "entryId already used for a different ledger entry",
      );
    }
    return { ledger: clone(ledger), entry: { ...existing }, duplicate: true };
  }
  if (input.grossKobo > ledger.balanceKobo) {
    throw new CoreError(
      "insufficient_claim_balance",
      "exit amount is more than the claim balance",
    );
  }
  const netKobo = input.grossKobo - input.feeKobo;
  const entry: ClaimLedgerEntry = {
    id: input.entryId,
    sellerId: ledger.sellerId,
    kind: "exit",
    amountKobo: input.grossKobo,
    feeKobo: input.feeKobo,
    netKobo,
    houseRulesFeeKobo: HOUSE_RULES_EXIT_FEE_KOBO as 0,
    txHash: input.txHash ?? null,
    createdAt: input.now,
    ...(input.note ? { note: input.note } : {}),
  };
  const next = clone(ledger);
  next.entries.push(entry);
  next.balanceKobo -= input.grossKobo;
  next.totalExitedGrossKobo += input.grossKobo;
  next.totalExitFeesKobo += input.feeKobo;
  next.totalExitedNetKobo += netKobo;
  next.updatedAt = input.now;
  return { ledger: next, entry: { ...entry }, duplicate: false };
}

export function claimBalanceKobo(ledger: SellerClaimLedger): number {
  return ledger.balanceKobo;
}

/**
 * Invariant check for a persisted/rehydrated ledger: totals must reconcile
 * with entries, balance must equal credits minus gross exits, credits must
 * carry hashes, and no entry may carry a HouseRules fee.
 */
export function validateClaimLedger(ledger: SellerClaimLedger): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const seen = new Set<string>();
  let credited = 0;
  let exitedGross = 0;
  let exitFees = 0;
  let exitedNet = 0;
  for (const entry of ledger.entries) {
    if (seen.has(entry.id)) errors.push(`duplicate entry id ${entry.id}`);
    seen.add(entry.id);
    if (entry.sellerId !== ledger.sellerId) errors.push(`entry ${entry.id} belongs to another seller`);
    if (entry.houseRulesFeeKobo !== 0) errors.push(`entry ${entry.id} carries a HouseRules fee`);
    if (entry.kind === "credit") {
      credited += entry.amountKobo;
      if (!isTxHash(entry.txHash)) errors.push(`credit ${entry.id} has no confirmed txHash`);
      if (entry.feeKobo !== 0) errors.push(`credit ${entry.id} must not carry a fee`);
    } else {
      exitedGross += entry.amountKobo;
      exitFees += entry.feeKobo;
      exitedNet += entry.netKobo;
      if (entry.netKobo !== entry.amountKobo - entry.feeKobo) {
        errors.push(`exit ${entry.id} net does not equal gross minus fee`);
      }
    }
  }
  if (ledger.totalCreditedKobo !== credited) errors.push("totalCreditedKobo does not reconcile");
  if (ledger.totalExitedGrossKobo !== exitedGross) errors.push("totalExitedGrossKobo does not reconcile");
  if (ledger.totalExitFeesKobo !== exitFees) errors.push("totalExitFeesKobo does not reconcile");
  if (ledger.totalExitedNetKobo !== exitedNet) errors.push("totalExitedNetKobo does not reconcile");
  if (ledger.balanceKobo !== credited - exitedGross) errors.push("balanceKobo does not reconcile");
  if (ledger.balanceKobo < 0) errors.push("balanceKobo is negative");
  return { ok: errors.length === 0, errors };
}
