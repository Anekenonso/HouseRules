/**
 * DB-backed stores (Neon Postgres via Drizzle) behind the same
 * interfaces as the in-memory demo stores:
 * - proof archive  -> proof_rows (unique id, unique tx_hash+kind)
 * - alert events   -> alert_events
 * - relayer idempotency -> idempotency_records (unique key + envelope)
 *
 * Selected only when DATABASE_URL is configured (see app/api/_shared.ts);
 * otherwise the labelled in-memory single-instance stores serve the
 * zero-secret demo. No secrets/PII are stored: proof rows are the
 * validated public rows, alerts carry codes + public hash, idempotency
 * stores fingerprints/hashes only — never a signed envelope.
 *
 * Live-DB behaviour is UNVERIFIED until run against a real Neon
 * database with the migration in drizzle/ applied; mapping/conflict
 * logic is unit-tested with an injected fake (tests/unit/db-stores).
 */
import { and, desc, eq } from "drizzle-orm";
import {
  sameRowContent,
  validateProofRow,
  type ArchiveOutcome,
  type ProofKind,
  type ProofRow,
  type ProofStore,
} from "@/lib/proof/archive";
import type { AlertEvent, AlertStore } from "@/lib/proof/alerts";
import type {
  ClaimOutcome,
  IdempotencyRegistry,
  SubmissionRecord,
  SubmissionResult,
  SubmissionState,
} from "@/lib/stellar/relayer";
import { db } from "./client";
import { alertEvents, idempotencyRecords, proofRows } from "./schema";

export type Db = ReturnType<typeof db>;

// ---------- row mapping (pure, unit-tested) ----------

export type ProofRowRecord = typeof proofRows.$inferSelect;

export function proofRowToRecord(row: ProofRow) {
  return {
    id: row.id,
    householdId: null,
    kind: row.kind,
    network: row.network,
    simulated: row.simulated,
    txHash: row.txHash,
    ledger: row.ledger,
    smartAccount: row.smartAccount,
    seller: row.seller,
    token: row.token,
    amountStroops: row.amountStroops,
    amountKobo: row.amountKobo,
    refusalCode: row.refusalCode,
    sellerName: "",
    fundingSource: row.fundingSource,
    seededAmountStroops: row.seededAmountStroops,
    pairLabel: row.pairLabel,
    repeatOfTxHash: row.repeatOfTxHash,
    exitGrossKobo: row.exitGrossKobo,
    exitFeeKobo: row.exitFeeKobo,
    exitNetKobo: row.exitNetKobo,
    exitApp: row.exitApp,
    consentTier: "public_anonymous" as const,
    attestation: row.attestation,
    createdAt: new Date(row.createdAt),
  };
}

/** Rebuild a validated ProofRow from a DB record; null if it no longer validates. */
export function recordToProofRow(record: ProofRowRecord): ProofRow | null {
  const validation = validateProofRow(
    {
      id: record.id,
      kind: record.kind,
      network: record.network,
      txHash: record.txHash,
      ...(record.ledger != null ? { ledger: record.ledger } : {}),
      ...(record.smartAccount ? { smartAccount: record.smartAccount } : {}),
      ...(record.seller ? { seller: record.seller } : {}),
      ...(record.token ? { token: record.token } : {}),
      ...(record.amountStroops ? { amountStroops: record.amountStroops } : {}),
      ...(record.amountKobo != null ? { amountKobo: record.amountKobo } : {}),
      refusalCode: record.refusalCode,
      ...(record.fundingSource ? { fundingSource: record.fundingSource } : {}),
      ...(record.seededAmountStroops ? { seededAmountStroops: record.seededAmountStroops } : {}),
      ...(record.pairLabel ? { pairLabel: record.pairLabel } : {}),
      ...(record.repeatOfTxHash ? { repeatOfTxHash: record.repeatOfTxHash } : {}),
      ...(record.exitGrossKobo != null ? { exitGrossKobo: record.exitGrossKobo } : {}),
      ...(record.exitFeeKobo != null ? { exitFeeKobo: record.exitFeeKobo } : {}),
      ...(record.exitNetKobo != null ? { exitNetKobo: record.exitNetKobo } : {}),
      ...(record.exitApp ? { exitApp: record.exitApp } : {}),
      ...(record.attestation ? { attestation: record.attestation } : {}),
      createdAt: new Date(record.createdAt).toISOString(),
    },
    // Rows were future-checked at insert; allow clock skew on read-back.
    new Date(Date.now() + 24 * 60 * 60 * 1000),
  );
  return validation.ok ? validation.row : null;
}

export type AlertEventRecord = typeof alertEvents.$inferSelect;

export function alertEventToRecord(event: AlertEvent) {
  return {
    id: event.id,
    network: event.network,
    type: event.type,
    severity: event.severity,
    code: event.code,
    txHash: event.txHash,
    refusalCode: event.refusalCode,
    message: event.message,
    webhookAttempted: event.webhook.attempted,
    webhookOk: event.webhook.ok,
    webhookStatus: event.webhook.status,
    createdAt: new Date(event.at),
  };
}

export function recordToAlertEvent(record: AlertEventRecord): AlertEvent {
  return {
    id: record.id,
    at: new Date(record.createdAt).toISOString(),
    network: record.network,
    type: record.type as AlertEvent["type"],
    severity: record.severity,
    code: record.code,
    txHash: record.txHash,
    refusalCode: record.refusalCode,
    message: record.message,
    webhook: {
      attempted: record.webhookAttempted,
      ok: record.webhookOk,
      status: record.webhookStatus,
    },
  };
}

export type IdempotencyRecordRow = typeof idempotencyRecords.$inferSelect;

export function recordToSubmission(row: IdempotencyRecordRow): SubmissionRecord {
  return {
    key: row.key,
    fingerprint: row.fingerprint,
    envelopeHash: row.envelopeHash,
    state: row.state,
    result: (row.result as SubmissionResult | null) ?? null,
    createdAt: new Date(row.createdAt).getTime(),
    updatedAt: new Date(row.updatedAt).getTime(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "23505" || /unique|duplicate key/i.test(String(error));
}

// ---------- proof store ----------

export class DbProofStore implements ProofStore {
  constructor(private database: Db = db()) {}

  async add(row: ProofRow): Promise<ArchiveOutcome> {
    const existing = await this.get(row.id);
    if (existing) {
      return sameRowContent(existing, row)
        ? { kind: "duplicate", row: existing }
        : { kind: "conflict", row: existing, reason: "id already archived with different content" };
    }
    if (row.txHash) {
      const prior = await this.getByHashKind(row.txHash, row.kind);
      if (prior) {
        return sameRowContent(prior, row)
          ? { kind: "duplicate", row: prior }
          : {
              kind: "conflict",
              row: prior,
              reason: "tx hash already archived for this kind with different content",
            };
      }
    }
    try {
      await this.database.insert(proofRows).values(proofRowToRecord(row));
      return { kind: "archived", row };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Lost a concurrent insert race: re-read and classify honestly.
      const winner =
        (await this.get(row.id)) ??
        (row.txHash ? await this.getByHashKind(row.txHash, row.kind) : undefined);
      if (winner) {
        return sameRowContent(winner, row)
          ? { kind: "duplicate", row: winner }
          : { kind: "conflict", row: winner, reason: "concurrent archive with different content" };
      }
      throw error;
    }
  }

  private async getByHashKind(txHash: string, kind: ProofKind) {
    const rows = await this.database
      .select()
      .from(proofRows)
      .where(and(eq(proofRows.txHash, txHash), eq(proofRows.kind, kind)))
      .limit(1);
    return rows[0] ? (recordToProofRow(rows[0]) ?? undefined) : undefined;
  }

  async list(
    filter: { kind?: ProofKind; network?: "testnet" | "mainnet"; limit?: number } = {},
  ): Promise<ProofRow[]> {
    const limit = Math.min(Math.max(filter.limit ?? 100, 1), 500);
    const conditions = [
      ...(filter.kind ? [eq(proofRows.kind, filter.kind)] : []),
      ...(filter.network ? [eq(proofRows.network, filter.network)] : []),
    ];
    const query = this.database.select().from(proofRows);
    const rows = await (conditions.length ? query.where(and(...conditions)) : query)
      .orderBy(desc(proofRows.createdAt))
      .limit(limit);
    return rows
      .map(recordToProofRow)
      .filter((r): r is ProofRow => r !== null);
  }

  async get(id: string): Promise<ProofRow | undefined> {
    const rows = await this.database
      .select()
      .from(proofRows)
      .where(eq(proofRows.id, id))
      .limit(1);
    return rows[0] ? (recordToProofRow(rows[0]) ?? undefined) : undefined;
  }
}

// ---------- alert store ----------

export class DbAlertStore implements AlertStore {
  constructor(private database: Db = db()) {}

  async add(event: AlertEvent): Promise<AlertEvent> {
    await this.database
      .insert(alertEvents)
      .values(alertEventToRecord(event))
      .onConflictDoNothing({ target: alertEvents.id });
    return event;
  }

  async list(limit = 50): Promise<AlertEvent[]> {
    const rows = await this.database
      .select()
      .from(alertEvents)
      .orderBy(desc(alertEvents.createdAt))
      .limit(Math.min(Math.max(limit, 1), 500));
    return rows.map(recordToAlertEvent);
  }
}

// ---------- idempotency registry ----------

export class DbIdempotencyRegistry implements IdempotencyRegistry {
  constructor(private database: Db = db()) {}

  async claim(input: {
    key: string;
    fingerprint: string;
    envelopeHash: string;
  }): Promise<ClaimOutcome> {
    const existing = await this.get(input.key);
    if (existing) {
      return existing.fingerprint !== input.fingerprint
        ? {
            kind: "conflict",
            record: existing,
            reason: "idempotency key already used with a different envelope/intent",
          }
        : { kind: "duplicate", record: existing };
    }
    const byEnvelope = await this.getByEnvelope(input.envelopeHash);
    if (byEnvelope) return { kind: "duplicate", record: byEnvelope };
    try {
      const inserted = await this.database
        .insert(idempotencyRecords)
        .values({
          key: input.key,
          fingerprint: input.fingerprint,
          envelopeHash: input.envelopeHash,
          state: "in_flight",
          result: null,
        })
        .returning();
      return { kind: "claimed", record: recordToSubmission(inserted[0]) };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const winner =
        (await this.get(input.key)) ?? (await this.getByEnvelope(input.envelopeHash));
      if (!winner) throw error;
      if (winner.key === input.key && winner.fingerprint !== input.fingerprint) {
        return {
          kind: "conflict",
          record: winner,
          reason: "idempotency key already used with a different envelope/intent",
        };
      }
      return { kind: "duplicate", record: winner };
    }
  }

  async complete(
    key: string,
    state: SubmissionState,
    result: SubmissionResult,
  ): Promise<void> {
    await this.database
      .update(idempotencyRecords)
      .set({ state, result, updatedAt: new Date() })
      .where(eq(idempotencyRecords.key, key));
  }

  async release(key: string): Promise<void> {
    // Only a claim that provably never reached submission is released.
    await this.database
      .delete(idempotencyRecords)
      .where(
        and(
          eq(idempotencyRecords.key, key),
          eq(idempotencyRecords.state, "in_flight"),
        ),
      );
  }

  async get(key: string): Promise<SubmissionRecord | undefined> {
    const rows = await this.database
      .select()
      .from(idempotencyRecords)
      .where(eq(idempotencyRecords.key, key))
      .limit(1);
    return rows[0] ? recordToSubmission(rows[0]) : undefined;
  }

  private async getByEnvelope(
    envelopeHash: string,
  ): Promise<SubmissionRecord | undefined> {
    const rows = await this.database
      .select()
      .from(idempotencyRecords)
      .where(eq(idempotencyRecords.envelopeHash, envelopeHash))
      .limit(1);
    return rows[0] ? recordToSubmission(rows[0]) : undefined;
  }
}
