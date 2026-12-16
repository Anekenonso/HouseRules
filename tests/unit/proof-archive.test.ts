import { describe, expect, it } from "vitest";
import {
  InMemoryProofStore,
  summarizeProofRows,
  toProofPageData,
  validateProofRow,
} from "@/lib/proof/archive";
import {
  InMemoryAlertStore,
  isAllowedWebhookUrl,
  recordAlert,
  validateAlertInput,
} from "@/lib/proof/alerts";
import { GET as proofGET, POST as proofPOST } from "@/app/api/proof/route";
import { POST as alertsPOST } from "@/app/api/alerts/route";

const HASH = "040a00711567be4f3f6b5ecadcd8f462d57da7e79e6793f7dd002e6ee71e1dd2";
const HASH2 = "14ab4a03d6082058e3aba0d85cac1578c4b749419c5bba6a85d158ee74e27ca8";

const recordedRefusal = {
  id: "proof-refusal-0001",
  kind: "recorded_refusal",
  txHash: HASH,
  ledger: 6263480,
  amountStroops: "10000000",
  refusalCode: 4108,
  attestation: "Tester payment refused on testnet 2026-12-15",
};

describe("proof row validation", () => {
  it("accepts a recorded refusal and derives explorer URL + decode", () => {
    const result = validateProofRow(recordedRefusal);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.row.simulated).toBe(false);
      expect(result.row.explorerUrl).toBe(
        `https://stellar.expert/explorer/testnet/tx/${HASH}`,
      );
      expect(result.row.refusal?.reason).toBe("unapproved_seller");
      expect(result.row.doesNotProve).toContain("bank/OPay");
    }
  });
  it("simulated rows must have txHash null and get no explorer URL", () => {
    const simulated = {
      id: "proof-simulated-01",
      kind: "simulated_refusal",
      txHash: null,
      amountStroops: "10000000",
      refusalCode: 3221,
    };
    const ok = validateProofRow(simulated);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.row.txHash).toBeNull();
      expect(ok.row.explorerUrl).toBeNull();
      expect(ok.row.proves).toContain("proves nothing on-chain");
    }
    expect(validateProofRow({ ...simulated, txHash: HASH }).ok).toBe(false);
    expect(validateProofRow({ ...simulated, ledger: 1 }).ok).toBe(false);
  });
  it("recorded rows require a real hash; codes must be known and kind-scoped", () => {
    expect(validateProofRow({ ...recordedRefusal, txHash: null }).ok).toBe(false);
    expect(validateProofRow({ ...recordedRefusal, txHash: "xyz" }).ok).toBe(false);
    expect(validateProofRow({ ...recordedRefusal, refusalCode: 9999 }).ok).toBe(false);
    // A submitted recorded refusal with an undecoded reason archives
    // with refusalCode null, labelled reason-unknown — never dropped.
    const unknownReason = validateProofRow({ ...recordedRefusal, refusalCode: null });
    expect(unknownReason.ok).toBe(true);
    if (unknownReason.ok) {
      expect(unknownReason.row.refusalCode).toBeNull();
      expect(unknownReason.row.refusal).toBeNull();
      expect(unknownReason.row.proves).toContain("reason was not decoded");
      expect(unknownReason.row.txHash).toBe(HASH);
    }
    // Simulated refusals are constructed, so they still require a code.
    expect(
      validateProofRow({
        id: "proof-simulated-03",
        kind: "simulated_refusal",
        txHash: null,
        amountStroops: "10000000",
        refusalCode: null,
      }).ok,
    ).toBe(false);
    expect(
      validateProofRow({
        id: "proof-payment-0001",
        kind: "payment",
        txHash: HASH2,
        amountStroops: "5000000",
        refusalCode: 4108,
      }).ok,
    ).toBe(false);
    expect(
      validateProofRow({ ...recordedRefusal, network: "public" }).ok,
    ).toBe(false);
  });
  it("rejects PII in attestation and unknown fields", () => {
    expect(
      validateProofRow({ ...recordedRefusal, attestation: "paid by ada@example.com" }).ok,
    ).toBe(false);
    expect(
      validateProofRow({ ...recordedRefusal, attestation: "call 0803 123 4567" }).ok,
    ).toBe(false);
    expect(
      validateProofRow({ ...recordedRefusal, testerName: "Ada" }).ok,
    ).toBe(false);
  });
});

describe("proof store + page data", () => {
  it("deduplicates by id and hash+kind; conflicts on changed content", async () => {
    const store = new InMemoryProofStore();
    const row = validateProofRow(recordedRefusal);
    if (!row.ok) throw new Error("fixture invalid");
    expect((await store.add(row.row)).kind).toBe("archived");
    expect((await store.add(row.row)).kind).toBe("duplicate");
    const changed = validateProofRow({ ...recordedRefusal, amountStroops: "20000000" });
    if (!changed.ok) throw new Error("fixture invalid");
    expect((await store.add(changed.row)).kind).toBe("conflict");
    const sameHashNewId = validateProofRow({ ...recordedRefusal, id: "proof-refusal-0002" });
    if (!sameHashNewId.ok) throw new Error("fixture invalid");
    expect((await store.add(sameHashNewId.row)).kind).toBe("duplicate");
  });
  it("summary counts only hashed rows as recorded proof", () => {
    const rows = [
      validateProofRow(recordedRefusal),
      validateProofRow({
        id: "proof-simulated-02",
        kind: "simulated_refusal",
        txHash: null,
        amountStroops: "10000000",
        refusalCode: 3016,
      }),
      validateProofRow({
        id: "proof-payment-0002",
        kind: "payment",
        txHash: HASH2,
        amountStroops: "5000000",
      }),
    ].map((r) => {
      if (!r.ok) throw new Error("fixture invalid");
      return r.row;
    });
    const summary = summarizeProofRows(rows);
    expect(summary.recordedProofCount).toBe(2);
    expect(summary.simulatedCount).toBe(1);
    expect(summary.recordedRefusalCount).toBe(1);
    expect(summary.recordedPaymentStroops).toBe("5000000");
    expect(toProofPageData(rows).network).toBe("testnet");
  });
});

describe("alerts", () => {
  it("validates slugs/codes and screens PII", () => {
    expect(
      validateAlertInput({ type: "refusal", code: "refusal_4108", refusalCode: 4108 }).ok,
    ).toBe(true);
    expect(
      validateAlertInput({ type: "system", code: "Bad Code!" }).ok,
    ).toBe(false);
    expect(
      validateAlertInput({
        type: "system",
        code: "oops",
        message: "email ada@example.com",
      }).ok,
    ).toBe(false);
    expect(
      validateAlertInput({ type: "system", code: "oops", refusalCode: 1234 }).ok,
    ).toBe(false);
  });
  it("webhook payload carries codes/hash only, never the message", async () => {
    const store = new InMemoryAlertStore();
    let payload: Record<string, unknown> = {};
    const event = await recordAlert(
      {
        type: "relayer_failure",
        severity: "critical",
        code: "submission_unknown",
        txHash: HASH,
        message: "internal note that must not leave",
      },
      {
        store,
        webhookUrl: "https://example.invalid/alerts",
        fetchFn: async (_url: string | URL | Request, init?: RequestInit) => {
          payload = JSON.parse(String(init?.body));
          return new Response("ok", { status: 200 });
        },
      },
    );
    expect(event.webhook).toEqual({ attempted: true, ok: true, status: 200 });
    expect(payload.txHash).toBe(HASH);
    expect(JSON.stringify(payload)).not.toContain("internal note");
    expect(isAllowedWebhookUrl("http://example.com/hook")).toBe(false);
    expect(isAllowedWebhookUrl("http://localhost:9999/hook")).toBe(true);
    expect(isAllowedWebhookUrl(undefined)).toBe(false);
  });
  it("webhook failure is recorded, not fatal", async () => {
    const event = await recordAlert(
      { type: "budget", severity: "warn", code: "demo_budget_exhausted" },
      {
        store: new InMemoryAlertStore(),
        webhookUrl: "https://example.invalid/alerts",
        fetchFn: async () => {
          throw new Error("down");
        },
      },
    );
    expect(event.webhook).toEqual({ attempted: true, ok: false, status: null });
  });
});

describe("proof + alerts API routes", () => {
  const post = (path: string, body: unknown) =>
    new Request(`http://localhost${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("POST /api/proof archives (201), duplicates (200), rejects simulated hash (400)", async () => {
    delete process.env.NEXT_PUBLIC_STELLAR_NETWORK;
    const row = { ...recordedRefusal, id: "proof-api-route-01", txHash: HASH2, refusalCode: 3221 };
    const created = await proofPOST(post("/api/proof", row));
    expect(created.status).toBe(201);
    const duplicate = await proofPOST(post("/api/proof", row));
    expect(duplicate.status).toBe(200);
    expect((await duplicate.json()).duplicate).toBe(true);
    const bad = await proofPOST(
      post("/api/proof", {
        id: "proof-api-route-02",
        kind: "simulated_refusal",
        txHash: HASH,
        amountStroops: "1000",
        refusalCode: 4108,
      }),
    );
    expect(bad.status).toBe(400);
    const list = await proofGET(new Request("http://localhost/api/proof?kind=recorded_refusal"));
    expect(list.status).toBe(200);
    const page = await list.json();
    expect(page.summary.recordedProofCount).toBeGreaterThanOrEqual(1);
    expect(page.rows.every((r: { kind: string }) => r.kind === "recorded_refusal")).toBe(true);
  });

  it("POST /api/alerts records (201) and rejects PII (400)", async () => {
    delete process.env.NEXT_PUBLIC_STELLAR_NETWORK;
    delete process.env.ALERT_WEBHOOK_URL;
    const created = await alertsPOST(
      post("/api/alerts", { type: "refusal", code: "refusal_4108", refusalCode: 4108, txHash: HASH }),
    );
    expect(created.status).toBe(201);
    const bad = await alertsPOST(
      post("/api/alerts", { type: "system", code: "oops", message: "call 0803 123 4567" }),
    );
    expect(bad.status).toBe(400);
  });
});
