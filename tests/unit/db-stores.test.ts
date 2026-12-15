import { describe, expect, it } from "vitest";
import {
  alertEventToRecord,
  proofRowToRecord,
  recordToAlertEvent,
  recordToProofRow,
  recordToSubmission,
  type AlertEventRecord,
  type ProofRowRecord,
} from "@/lib/db/stores";
import { validateProofRow } from "@/lib/proof/archive";
import type { AlertEvent } from "@/lib/proof/alerts";

const HASH =
  "58334b716192ff839556bfbb99f3f3900bd0f83e951903906f5dfb73586ab6e6";

describe("DB store row mapping", () => {
  it("round-trips a recorded proof row through the DB record shape", () => {
    const validation = validateProofRow({
      id: "proof-row-1",
      kind: "payment",
      txHash: HASH,
      amountStroops: "15000000",
      attestation: "Family tester payment, testnet",
      createdAt: "2026-12-15T12:00:00.000Z",
    });
    expect(validation.ok).toBe(true);
    if (!validation.ok) return;
    const record = proofRowToRecord(validation.row) as ProofRowRecord;
    expect(record.txHash).toBe(HASH);
    expect(record.simulated).toBe(false);
    const back = recordToProofRow(record);
    expect(back?.txHash).toBe(HASH);
    expect(back?.amountStroops).toBe("15000000");
    expect(back?.explorerUrl).toContain(HASH);
  });

  it("round-trips a simulated refusal with txHash null (never proof)", () => {
    const validation = validateProofRow({
      id: "proof-row-2",
      kind: "simulated_refusal",
      txHash: null,
      refusalCode: 4108,
      amountKobo: 150_000,
      createdAt: "2026-12-15T12:00:00.000Z",
    });
    expect(validation.ok).toBe(true);
    if (!validation.ok) return;
    const record = proofRowToRecord(validation.row) as ProofRowRecord;
    expect(record.txHash).toBeNull();
    expect(record.simulated).toBe(true);
    const back = recordToProofRow(record);
    expect(back?.txHash).toBeNull();
    expect(back?.explorerUrl).toBeNull();
    expect(back?.simulated).toBe(true);
  });

  it("rejects a corrupted DB record instead of serving it as proof", () => {
    const validation = validateProofRow({
      id: "proof-row-3",
      kind: "payment",
      txHash: HASH,
      amountStroops: "100",
      createdAt: "2026-12-15T12:00:00.000Z",
    });
    if (!validation.ok) throw new Error("fixture invalid");
    const record = proofRowToRecord(validation.row) as ProofRowRecord;
    expect(recordToProofRow({ ...record, txHash: "not-a-hash" })).toBeNull();
  });

  it("round-trips alert events without PII fields", () => {
    const event: AlertEvent = {
      id: "alert-1",
      at: "2026-12-15T12:00:00.000Z",
      network: "testnet",
      type: "refusal",
      severity: "info",
      code: "refusal_4108",
      txHash: HASH,
      refusalCode: 4108,
      message: null,
      webhook: { attempted: true, ok: true, status: 200 },
    };
    const record = alertEventToRecord(event) as AlertEventRecord;
    expect(recordToAlertEvent(record)).toEqual(event);
  });

  it("maps idempotency records with result and timestamps", () => {
    const record = recordToSubmission({
      key: "key-1",
      fingerprint: "fp",
      envelopeHash: "env",
      state: "unknown",
      result: null,
      createdAt: new Date("2026-12-15T12:00:00.000Z"),
      updatedAt: new Date("2026-12-15T12:01:00.000Z"),
    });
    expect(record.state).toBe("unknown");
    expect(record.result).toBeNull();
    expect(record.updatedAt).toBeGreaterThan(record.createdAt);
  });
});
