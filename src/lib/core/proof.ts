/**
 * Proof rows: the public archive behind "every payment leaves proof".
 *
 * Honest limits, enforced in code:
 * - A submitted row MUST carry its real transaction hash; a simulated
 *   refusal MUST carry none and is never pitched as rejection proof.
 *   Recorded refusals are deliberately submitted failed transactions.
 * - A hash proves money moved on-chain (or a submitted payment was
 *   refused), the amount, and the destination. It does not prove naira
 *   landed in a bank/OPay account, that goods changed hands, that the
 *   people are distinct, or willingness to pay. Attestations that claim
 *   otherwise are rejected.
 * - Testnet only: rows are labelled testnet and prove testnet behaviour,
 *   not mainnet value transfer.
 */

import {
  CONSENT_TIERS,
  CoreError,
  assertId,
  isKobo,
  isTxHash,
  parseTimeMs,
  type ConsentTier,
} from "./types";

export type ProofKind =
  | "payment_confirmed"
  | "payment_refused_submitted"
  | "payment_refused_simulated"
  | "household_funded"
  | "household_swept"
  | "seller_enrolled"
  | "seller_exit";

/** Shared API contract — do not rename fields. */
export interface ProofRow {
  id: string;
  kind: ProofKind;
  txHash: string | null;
  amountKobo: number;
  sellerName: string;
  consentTier: ConsentTier;
  attestation: string;
  createdAt: string;
}

export const PROOF_KINDS: readonly ProofKind[] = [
  "payment_confirmed",
  "payment_refused_submitted",
  "payment_refused_simulated",
  "household_funded",
  "household_swept",
  "seller_enrolled",
  "seller_exit",
];

/** Kinds that were actually submitted on-chain and must carry a hash. */
export function isSubmittedKind(kind: ProofKind): boolean {
  return kind !== "payment_refused_simulated";
}

export function isSimulatedKind(kind: ProofKind): boolean {
  return kind === "payment_refused_simulated";
}

/** Kinds where a seller name is meaningful and required. */
const SELLER_KINDS: ReadonlySet<ProofKind> = new Set([
  "payment_confirmed",
  "payment_refused_submitted",
  "payment_refused_simulated",
  "seller_enrolled",
  "seller_exit",
]);

/**
 * Claims a hash can never support. An attestation containing one of these
 * (case-insensitive) is rejected so overclaiming cannot enter the archive
 * by copy-paste.
 */
export const FORBIDDEN_ATTESTATION_CLAIMS: readonly string[] = [
  "naira landed",
  "landed in her bank",
  "landed in his bank",
  "landed in a bank",
  "bank account credited",
  "opay account credited",
  "credited to her opay",
  "credited to his opay",
  "goods delivered",
  "goods changed hands",
  "distinct real people",
  "willingness to pay",
  "mainnet",
];

export function defaultAttestation(kind: ProofKind): string {
  switch (kind) {
    case "payment_confirmed":
      return "Testnet transaction confirmed on-chain. Proves the amount and destination moved on-chain under the payer's rules; does not prove bank/OPay credit or delivery of goods.";
    case "payment_refused_submitted":
      return "Testnet transaction was deliberately submitted and refused on-chain; balances unchanged. Proves the account rules refused this payment; nothing more.";
    case "payment_refused_simulated":
      return "Simulated refusal only (testnet preview) — nothing was submitted, no hash exists, balances unchanged. This is not rejection proof.";
    case "household_funded":
      return "Testnet funding transaction confirmed on-chain. Proves testnet value entered the household account; not a bank deposit.";
    case "household_swept":
      return "Testnet sweep transaction confirmed on-chain. Proves remaining testnet value returned to the payer; not a bank credit.";
    case "seller_enrolled":
      return "Testnet enrolment transaction confirmed on-chain. Proves the seller claim address exists; proves no payment by itself.";
    case "seller_exit":
      return "Testnet exit transaction confirmed on-chain; the seller bore their own exit fee. Does not prove bank/OPay credit.";
  }
}

export interface ProofRowValidation {
  ok: boolean;
  errors: string[];
}

export function validateProofRow(row: ProofRow): ProofRowValidation {
  const errors: string[] = [];
  if (!row || typeof row !== "object") return { ok: false, errors: ["row must be an object"] };
  if (typeof row.id !== "string" || !row.id.trim()) errors.push("id must be non-empty");
  if (!PROOF_KINDS.includes(row.kind)) errors.push(`kind must be one of ${PROOF_KINDS.join(", ")}`);
  if (!CONSENT_TIERS.includes(row.consentTier)) {
    errors.push(`consentTier must be one of ${CONSENT_TIERS.join(", ")}`);
  }
  if (!isKobo(row.amountKobo) || row.amountKobo < 0) {
    errors.push("amountKobo must be non-negative integer kobo");
  }
  if (
    (row.kind === "payment_confirmed" || row.kind === "seller_exit") &&
    isKobo(row.amountKobo) &&
    row.amountKobo <= 0
  ) {
    errors.push(`${row.kind} amountKobo must be positive`);
  }
  if (typeof row.sellerName !== "string") {
    errors.push("sellerName must be a string");
  } else if (SELLER_KINDS.has(row.kind) && !row.sellerName.trim()) {
    errors.push(`sellerName is required for ${row.kind}`);
  } else if (row.sellerName.length > 80) {
    errors.push("sellerName is too long");
  }
  if (isSubmittedKind(row.kind)) {
    if (!isTxHash(row.txHash)) {
      errors.push(`${row.kind} was submitted on-chain and must carry a 64-hex txHash`);
    }
  } else if (row.txHash !== null) {
    errors.push("simulated rows must have txHash null — a simulation has no hash");
  }
  const attestation = typeof row.attestation === "string" ? row.attestation.trim() : "";
  if (!attestation) {
    errors.push("attestation is required: say what this row does and does not prove");
  } else {
    const lower = attestation.toLowerCase();
    for (const claim of FORBIDDEN_ATTESTATION_CLAIMS) {
      if (lower.includes(claim)) {
        errors.push(`attestation overclaims: a hash does not prove "${claim}"`);
      }
    }
    if (isSimulatedKind(row.kind) && !lower.includes("simulat")) {
      errors.push("simulated rows must be labelled simulated in the attestation");
    }
  }
  try {
    parseTimeMs(row.createdAt, "createdAt");
  } catch {
    errors.push("createdAt must be an ISO timestamp");
  }
  return { ok: errors.length === 0, errors };
}

export interface BuildProofRowInput {
  id: string;
  kind: ProofKind;
  txHash?: string | null;
  amountKobo: number;
  sellerName?: string;
  consentTier: ConsentTier;
  /** Defaults to the honest per-kind attestation. */
  attestation?: string;
  createdAt: string;
}

export function buildProofRow(input: BuildProofRowInput): ProofRow {
  assertId(input.id, "proof row id");
  const row: ProofRow = {
    id: input.id,
    kind: input.kind,
    txHash: input.txHash ?? null,
    amountKobo: input.amountKobo,
    sellerName: input.sellerName ?? "",
    consentTier: input.consentTier,
    attestation: input.attestation ?? defaultAttestation(input.kind),
    createdAt: input.createdAt,
  };
  const validation = validateProofRow(row);
  if (!validation.ok) {
    throw new CoreError("invalid_proof_row", validation.errors.join("; "));
  }
  return row;
}

// ---------------------------------------------------------------------------
// Archive validation + summary
// ---------------------------------------------------------------------------

export interface ProofArchiveValidation {
  ok: boolean;
  errors: string[];
}

/**
 * Whole-archive checks: every row valid, ids unique, and no transaction
 * hash reused across rows (one hash = one on-chain event; reuse would
 * double-count proof).
 */
export function validateProofArchive(rows: readonly ProofRow[]): ProofArchiveValidation {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  const seenHashes = new Map<string, string>();
  for (const row of rows) {
    const validation = validateProofRow(row);
    for (const error of validation.errors) errors.push(`${row?.id ?? "?"}: ${error}`);
    if (row && typeof row.id === "string") {
      if (seenIds.has(row.id)) errors.push(`duplicate proof row id ${row.id}`);
      seenIds.add(row.id);
    }
    if (row && isTxHash(row.txHash)) {
      const prior = seenHashes.get(row.txHash);
      if (prior) errors.push(`txHash reused by rows ${prior} and ${row.id}`);
      seenHashes.set(row.txHash, row.id);
    }
  }
  return { ok: errors.length === 0, errors };
}

export interface ProofArchiveSummary {
  totalRows: number;
  submittedRows: number;
  simulatedRows: number;
  confirmedPayments: number;
  confirmedKobo: number;
  submittedRefusals: number;
  simulatedRefusals: number;
  byKind: Record<ProofKind, number>;
}

export function summarizeProofArchive(rows: readonly ProofRow[]): ProofArchiveSummary {
  const byKind = Object.fromEntries(PROOF_KINDS.map((k) => [k, 0])) as Record<ProofKind, number>;
  let confirmedKobo = 0;
  for (const row of rows) {
    if (PROOF_KINDS.includes(row.kind)) byKind[row.kind] += 1;
    if (row.kind === "payment_confirmed") confirmedKobo += row.amountKobo;
  }
  return {
    totalRows: rows.length,
    submittedRows: rows.filter((r) => isSubmittedKind(r.kind)).length,
    simulatedRows: rows.filter((r) => isSimulatedKind(r.kind)).length,
    confirmedPayments: byKind.payment_confirmed,
    confirmedKobo,
    submittedRefusals: byKind.payment_refused_submitted,
    simulatedRefusals: byKind.payment_refused_simulated,
    byKind,
  };
}

/**
 * What the public proof page may show. household_only rows are withheld
 * entirely; public_anonymous rows hide the seller name. The attestation
 * (honest limits) is always shown.
 */
export function publicProofView(row: ProofRow): ProofRow | null {
  if (row.consentTier === "household_only") return null;
  if (row.consentTier === "public_anonymous") {
    return { ...row, sellerName: row.sellerName ? "Approved seller" : "" };
  }
  return { ...row };
}
