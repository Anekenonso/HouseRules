/**
 * Proof archiver: validated, honestly-labelled proof rows + page data.
 *
 * Honesty rules enforced here, not just in copy:
 * - Simulated refusals MUST have txHash = null and no explorer URL.
 *   They are never counted as rejection proof.
 * - Recorded refusals and payments MUST carry a 64-hex hash on their
 *   labelled network (testnet rows never masquerade as mainnet proof).
 * - Tester disclosure is per row: fundingSource own|seeded (seeded
 *   requires the seeded amount), pseudonymous pairLabel, repeatOfTxHash
 *   for repeat payments, and seller-exit gross/fee/exact-net + exit app.
 *   The hash proves submission + on-chain outcome; it does not prove
 *   naira landed in a bank/OPay account, goods changed hands, or that
 *   distinct real people were involved.
 * - Refusal rows carry a known numeric code (4108/3221/3016/3000) when
 *   one was decoded; payment rows carry none. Unknown codes are
 *   rejected, not guessed. A submitted recorded refusal whose reason
 *   could not be decoded is still archived with refusalCode null and
 *   labelled reason-unknown — dropping the row silently (the old
 *   behaviour) left a real failed hash with no proof row while the UI
 *   claimed it was archived. Simulated refusals still require a code:
 *   they are constructed, so there is no decode to fail.
 * - No PII: strict schema, no names/emails/phones; attestation is a
 *   short public label screened for email/phone/secret patterns.
 *
 * Storage is behind an interface; the in-memory implementation is a
 * single-instance demo store. The DB implementation
 * (src/lib/db/stores.ts) enforces unique(id) and unique(tx_hash, kind)
 * on proof_rows (src/lib/db/schema.ts).
 */
import { StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";
import {
  explorerTxUrlOrNull,
  isContractAddress,
  normalizeTxHash,
} from "@/lib/stellar/explorer";
import {
  activeNetwork,
  type StellarNetworkName,
} from "@/lib/stellar/network";
import {
  decodeRefusal,
  isKnownRefusalCode,
  type DecodedRefusal,
} from "@/lib/stellar/refusal";

export const PROOF_KINDS = [
  "payment",
  "recorded_refusal",
  "simulated_refusal",
  "seller_exit",
] as const;
export type ProofKind = (typeof PROOF_KINDS)[number];

const PII_PATTERNS: Array<[RegExp, string]> = [
  [/[^\s@]+@[^\s@]+\.[^\s@]+/, "email address"],
  [/\bS[A-Z2-7]{55}\b/, "secret key"],
  [/\b(seed phrase|password|secret key)\b/i, "secret material"],
];

export function findPii(value: string): string | null {
  for (const [pattern, label] of PII_PATTERNS) {
    if (pattern.test(value)) return label;
  }
  // Phone-like: a run of digits/spaces/dashes with >=10 digits.
  // ISO dates (2026-12-15, 8 digits) and grouped amounts pass.
  for (const run of value.matchAll(/\+?\d[\d\s-]{7,}\d/g)) {
    if (run[0].replace(/\D/g, "").length >= 10) return "phone-like number";
  }
  return null;
}

const address = z
  .string()
  .refine(
    (v) => StrKey.isValidEd25519PublicKey(v) || isContractAddress(v),
    "must be a G or C address",
  );

export const proofRowInputSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/, "id must be 8-128 chars [A-Za-z0-9_-]"),
  kind: z.enum(PROOF_KINDS),
  network: z.enum(["testnet", "mainnet"]).default(() => activeNetwork().name),
  txHash: z.string().nullable().optional(),
  ledger: z.number().int().positive().optional(),
  smartAccount: z.string().refine(isContractAddress, "smartAccount must be a C address").optional(),
  seller: address.optional(),
  token: z.string().refine(isContractAddress, "token must be a C address").optional(),
  amountStroops: z
    .string()
    .regex(/^[1-9]\d*$/, "amountStroops must be a positive integer string")
    .optional(),
  amountKobo: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  refusalCode: z
    .number()
    .int()
    .refine(isKnownRefusalCode, "refusalCode must be a known code (4108/3221/3016/3000)")
    .nullable()
    .optional(),
  fundingSource: z.enum(["own", "seeded"]).optional(),
  seededAmountStroops: z
    .string()
    .regex(/^[1-9]\d*$/, "seededAmountStroops must be a positive integer string")
    .optional(),
  /** Pseudonymous tester pair label, e.g. "pair-03" — never a real name. */
  pairLabel: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,31}$/, "pairLabel must be a lowercase slug")
    .optional(),
  /** Hash of the first payment when this row is a repeat payment. */
  repeatOfTxHash: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "repeatOfTxHash must be 64 hex characters")
    .optional(),
  exitGrossKobo: z.number().int().positive().optional(),
  exitFeeKobo: z.number().int().nonnegative().optional(),
  exitNetKobo: z.number().int().positive().optional(),
  exitApp: z.string().min(2).max(40).optional(),
  attestation: z
    .string()
    .min(3)
    .max(280)
    .refine((v) => findPii(v) === null, "attestation must not contain PII or secrets")
    .optional(),
  createdAt: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), "createdAt must be an ISO date")
    .optional(),
});

export type ProofRowInput = z.infer<typeof proofRowInputSchema>;

export interface ProofRow {
  id: string;
  kind: ProofKind;
  network: StellarNetworkName;
  simulated: boolean;
  txHash: string | null;
  explorerUrl: string | null;
  ledger: number | null;
  smartAccount: string | null;
  seller: string | null;
  token: string | null;
  amountStroops: string | null;
  amountKobo: number | null;
  refusalCode: number | null;
  refusal: DecodedRefusal | null;
  fundingSource: "own" | "seeded" | null;
  seededAmountStroops: string | null;
  pairLabel: string | null;
  repeatOfTxHash: string | null;
  exitGrossKobo: number | null;
  exitFeeKobo: number | null;
  exitNetKobo: number | null;
  exitApp: string | null;
  attestation: string | null;
  /** What this row proves, in plain language. */
  proves: string;
  /** What it does not prove. Always present; never omitted for hype. */
  doesNotProve: string;
  createdAt: string;
}

export type ProofValidation =
  | { ok: true; row: ProofRow }
  | { ok: false; issues: string[] };

const DOES_NOT_PROVE =
  "Does not prove naira landed in a bank/OPay account, goods changed hands, or distinct real people/willingness to pay.";

function provesLabel(kind: ProofKind, refusalCode?: number | null): string {
  switch (kind) {
    case "payment":
      return "Proves this amount moved on-chain to this destination under the account rules (public on-chain).";
    case "recorded_refusal":
      return refusalCode == null
        ? "Proves this payment was submitted and failed on-chain; the refusal reason was not decoded, so this hash alone does not prove which rule refused it. Balances unchanged apart from the fee."
        : "Proves this payment was submitted and refused on-chain; balances unchanged apart from the fee.";
    case "simulated_refusal":
      return "Simulated only — proves nothing on-chain. No hash, never pitched as rejection proof.";
    case "seller_exit":
      return "Proves the seller cash-out step on Stellar; any naira payout after that is a separate step and is marked separately.";
  }
}

export function validateProofRow(
  input: unknown,
  now: Date = new Date(),
): ProofValidation {
  const parsed = proofRowInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map(
        (i) => `${i.path.join(".") || "body"}: ${i.message}`,
      ),
    };
  }
  const data = parsed.data;
  const issues: string[] = [];
  const simulated = data.kind === "simulated_refusal";
  const isRefusal = simulated || data.kind === "recorded_refusal";
  const txHash = data.txHash == null ? null : normalizeTxHash(data.txHash);

  if (data.txHash != null && txHash === null) {
    issues.push("txHash: must be 64 hex characters");
  }
  if (simulated && data.txHash != null) {
    issues.push("txHash: simulated rows must have txHash null (no hash, no proof claim)");
  }
  if (!simulated && txHash === null) {
    issues.push("txHash: recorded rows require a real submitted-transaction hash");
  }
  if (simulated && data.refusalCode == null) {
    issues.push("refusalCode: simulated refusal rows require a known numeric refusal code");
  }
  // recorded_refusal with refusalCode null is archived as
  // reason-unknown (see header); a present code must be known, which
  // the schema already enforces.
  if (!isRefusal && data.refusalCode != null) {
    issues.push("refusalCode: only refusal rows carry a refusal code");
  }
  if (data.amountStroops === undefined && data.amountKobo === undefined) {
    issues.push("amountStroops: an amount (stroops and/or kobo) is required");
  }
  if (simulated && data.ledger !== undefined) {
    issues.push("ledger: simulated rows have no ledger");
  }
  if (data.fundingSource === "seeded" && !data.seededAmountStroops) {
    issues.push("seededAmountStroops: seeded rows must disclose the seeded amount");
  }
  if (data.fundingSource !== "seeded" && data.seededAmountStroops) {
    issues.push("seededAmountStroops: only seeded rows carry a seeded amount");
  }
  if (data.kind === "seller_exit") {
    if (data.exitGrossKobo == null || data.exitFeeKobo == null || data.exitNetKobo == null) {
      issues.push("exitGrossKobo/exitFeeKobo/exitNetKobo: seller-exit rows must record gross, fee and exact net");
    } else if (data.exitGrossKobo - data.exitFeeKobo !== data.exitNetKobo) {
      issues.push("exitNetKobo: exact net must equal gross minus fee");
    }
    if (!data.exitApp) issues.push("exitApp: seller-exit rows must name the exit app");
  }
  if (data.createdAt && Date.parse(data.createdAt) > now.getTime() + 5 * 60_000) {
    issues.push("createdAt: cannot be in the future");
  }
  if (issues.length > 0) return { ok: false, issues };

  return {
    ok: true,
    row: {
      id: data.id,
      kind: data.kind,
      network: data.network,
      simulated,
      txHash: simulated ? null : txHash,
      explorerUrl: simulated ? null : explorerTxUrlOrNull(txHash, data.network),
      ledger: data.ledger ?? null,
      smartAccount: data.smartAccount ?? null,
      seller: data.seller ?? null,
      token: data.token ?? null,
      amountStroops: data.amountStroops ?? null,
      amountKobo: data.amountKobo ?? null,
      refusalCode: data.refusalCode ?? null,
      refusal: data.refusalCode != null ? decodeRefusal(data.refusalCode) : null,
      fundingSource: data.fundingSource ?? null,
      seededAmountStroops: data.seededAmountStroops ?? null,
      pairLabel: data.pairLabel ?? null,
      repeatOfTxHash: data.repeatOfTxHash?.toLowerCase() ?? null,
      exitGrossKobo: data.exitGrossKobo ?? null,
      exitFeeKobo: data.exitFeeKobo ?? null,
      exitNetKobo: data.exitNetKobo ?? null,
      exitApp: data.exitApp ?? null,
      attestation: data.attestation ?? null,
      proves: provesLabel(data.kind, data.refusalCode),
      doesNotProve: DOES_NOT_PROVE,
      createdAt: data.createdAt ?? now.toISOString(),
    },
  };
}

// ---------- Store ----------

export type ArchiveOutcome =
  | { kind: "archived"; row: ProofRow }
  | { kind: "duplicate"; row: ProofRow }
  | { kind: "conflict"; row: ProofRow; reason: string };

export interface ProofStore {
  add(row: ProofRow): Promise<ArchiveOutcome>;
  list(filter?: { kind?: ProofKind; network?: StellarNetworkName; limit?: number }): Promise<ProofRow[]>;
  get(id: string): Promise<ProofRow | undefined>;
}

export function sameRowContent(a: ProofRow, b: ProofRow): boolean {
  return (
    a.kind === b.kind &&
    a.network === b.network &&
    a.txHash === b.txHash &&
    a.amountStroops === b.amountStroops &&
    a.refusalCode === b.refusalCode &&
    a.seller === b.seller &&
    a.smartAccount === b.smartAccount
  );
}

export class InMemoryProofStore implements ProofStore {
  private rows = new Map<string, ProofRow>();
  private byHashKind = new Map<string, string>(); // `${txHash}:${kind}` -> id
  constructor(private maxRows = 5_000) {}

  async add(row: ProofRow): Promise<ArchiveOutcome> {
    const existing = this.rows.get(row.id);
    if (existing) {
      return sameRowContent(existing, row)
        ? { kind: "duplicate", row: existing }
        : { kind: "conflict", row: existing, reason: "id already archived with different content" };
    }
    if (row.txHash) {
      const priorId = this.byHashKind.get(`${row.txHash}:${row.kind}`);
      const prior = priorId ? this.rows.get(priorId) : undefined;
      if (prior) {
        return sameRowContent(prior, row)
          ? { kind: "duplicate", row: prior }
          : { kind: "conflict", row: prior, reason: "tx hash already archived for this kind with different content" };
      }
    }
    if (this.rows.size >= this.maxRows) {
      return { kind: "conflict", row, reason: "proof store at capacity" };
    }
    this.rows.set(row.id, row);
    if (row.txHash) this.byHashKind.set(`${row.txHash}:${row.kind}`, row.id);
    return { kind: "archived", row };
  }

  async list(filter: { kind?: ProofKind; network?: StellarNetworkName; limit?: number } = {}): Promise<ProofRow[]> {
    const limit = Math.min(Math.max(filter.limit ?? 100, 1), 500);
    return [...this.rows.values()]
      .filter((r) => (!filter.kind || r.kind === filter.kind) && (!filter.network || r.network === filter.network))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  async get(id: string): Promise<ProofRow | undefined> {
    return this.rows.get(id);
  }
}

// ---------- Page data ----------

export interface ProofSummary {
  totalRows: number;
  /** Rows with a real hash. Simulated rows are excluded by construction. */
  recordedProofCount: number;
  simulatedCount: number;
  paymentCount: number;
  recordedRefusalCount: number;
  sellerExitCount: number;
  /** Sum of recorded payment amounts, token stroops as a string. */
  recordedPaymentStroops: string;
  byKind: Record<ProofKind, number>;
  label: string;
}

export function summarizeProofRows(
  rows: ProofRow[],
  network: StellarNetworkName = activeNetwork().name,
): ProofSummary {
  const byKind: Record<ProofKind, number> = {
    payment: 0,
    recorded_refusal: 0,
    simulated_refusal: 0,
    seller_exit: 0,
  };
  let paymentStroops = 0n;
  for (const row of rows) {
    byKind[row.kind] += 1;
    if (row.kind === "payment" && row.txHash && row.amountStroops) {
      paymentStroops += BigInt(row.amountStroops);
    }
  }
  return {
    totalRows: rows.length,
    recordedProofCount: rows.filter((r) => r.txHash !== null).length,
    simulatedCount: byKind.simulated_refusal,
    paymentCount: byKind.payment,
    recordedRefusalCount: byKind.recorded_refusal,
    sellerExitCount: byKind.seller_exit,
    recordedPaymentStroops: paymentStroops.toString(),
    byKind,
    label:
      `${network === "mainnet" ? "Mainnet" : "Testnet"} proof rows only. ` +
      "Simulated rows have no hash and are not counted as proof. " +
      "Hashes prove on-chain submission/outcome, not bank/OPay credit.",
  };
}

export interface ProofPageData {
  network: StellarNetworkName;
  generatedAt: string;
  summary: ProofSummary;
  rows: ProofRow[];
}

/**
 * Proof page data for one network (default: active). Rows from the
 * other network are filtered out — testnet proof never pads mainnet,
 * and counts never blend networks.
 */
export function toProofPageData(
  rows: ProofRow[],
  now: Date = new Date(),
  network: StellarNetworkName = activeNetwork().name,
): ProofPageData {
  const scoped = rows.filter((r) => r.network === network);
  return {
    network,
    generatedAt: now.toISOString(),
    summary: summarizeProofRows(scoped, network),
    rows: [...scoped].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}
