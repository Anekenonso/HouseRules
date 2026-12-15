import { describe, expect, it } from "vitest";
import {
  buildProofRow,
  defaultAttestation,
  isSimulatedKind,
  isSubmittedKind,
  publicProofView,
  summarizeProofArchive,
  validateProofArchive,
  validateProofRow,
  type ProofRow,
} from "@/lib/core";

const T0 = "2026-12-15T10:00:00.000Z";
const HASH = "c".repeat(64);
const HASH2 = "d".repeat(64);

const confirmed = (over: Partial<ProofRow> = {}): ProofRow => ({
  id: "proof_1",
  kind: "payment_confirmed",
  txHash: HASH,
  amountKobo: 245_000,
  sellerName: "Adaeze Fabrics",
  consentTier: "public_named",
  attestation: defaultAttestation("payment_confirmed"),
  createdAt: T0,
  ...over,
});

describe("proof row validation (honest limits)", () => {
  it("accepts a confirmed row with a real hash", () => {
    expect(validateProofRow(confirmed())).toEqual({ ok: true, errors: [] });
    expect(isSubmittedKind("payment_confirmed")).toBe(true);
    expect(isSimulatedKind("payment_refused_simulated")).toBe(true);
  });

  it("submitted rows must carry a 64-hex hash", () => {
    expect(validateProofRow(confirmed({ txHash: null })).ok).toBe(false);
    expect(validateProofRow(confirmed({ txHash: "xyz" })).ok).toBe(false);
    expect(validateProofRow(confirmed({ txHash: HASH.toUpperCase() })).ok).toBe(false);
    const refusedSubmitted = confirmed({
      id: "proof_2",
      kind: "payment_refused_submitted",
      txHash: null,
      attestation: defaultAttestation("payment_refused_submitted"),
    });
    expect(validateProofRow(refusedSubmitted).errors.join(" ")).toMatch(/txHash/);
  });

  it("simulated refusals must have no hash and be labelled simulated", () => {
    const simulated = buildProofRow({
      id: "proof_sim",
      kind: "payment_refused_simulated",
      amountKobo: 245_000,
      sellerName: "Adaeze Fabrics",
      consentTier: "household_only",
      createdAt: T0,
    });
    expect(simulated.txHash).toBeNull();
    expect(simulated.attestation).toMatch(/not rejection proof/i);
    expect(validateProofRow({ ...simulated, txHash: HASH }).ok).toBe(false);
    expect(
      validateProofRow({ ...simulated, attestation: "The account refused it." }).ok,
    ).toBe(false);
    expect(() =>
      buildProofRow({
        id: "proof_sim2",
        kind: "payment_refused_simulated",
        txHash: HASH,
        amountKobo: 1,
        sellerName: "Adaeze Fabrics",
        consentTier: "household_only",
        createdAt: T0,
      }),
    ).toThrowError(expect.objectContaining({ code: "invalid_proof_row" }));
  });

  it("attestations that overclaim what a hash proves are rejected", () => {
    for (const claim of [
      "Proves naira landed in her bank account.",
      "Bank account credited in full.",
      "Goods delivered to the household.",
      "Proves distinct real people tested this.",
      "Mainnet payment confirmed.",
    ]) {
      expect(validateProofRow(confirmed({ attestation: claim })).ok).toBe(false);
    }
  });

  it("seller kinds require a seller name; amounts are integer kobo", () => {
    expect(validateProofRow(confirmed({ sellerName: " " })).ok).toBe(false);
    expect(validateProofRow(confirmed({ amountKobo: 0 })).ok).toBe(false);
    expect(validateProofRow(confirmed({ amountKobo: 10.5 })).ok).toBe(false);
    const funded = buildProofRow({
      id: "proof_fund",
      kind: "household_funded",
      txHash: HASH2,
      amountKobo: 4_500_000,
      consentTier: "public_anonymous",
      createdAt: T0,
    });
    expect(funded.sellerName).toBe("");
  });

  it("default attestations never claim bank credit or delivery", () => {
    for (const kind of [
      "payment_confirmed",
      "payment_refused_submitted",
      "payment_refused_simulated",
      "household_funded",
      "household_swept",
      "seller_enrolled",
      "seller_exit",
    ] as const) {
      const row = buildProofRow({
        id: `proof_${kind}`,
        kind,
        txHash: isSubmittedKind(kind) ? HASH : null,
        amountKobo: 100_000,
        sellerName: "Adaeze Fabrics",
        consentTier: "public_named",
        createdAt: T0,
      });
      expect(validateProofRow(row).ok).toBe(true);
      expect(row.attestation.toLowerCase()).toContain("testnet");
    }
  });
});

describe("proof archive", () => {
  const archive: ProofRow[] = [
    confirmed(),
    confirmed({
      id: "proof_2",
      kind: "payment_refused_submitted",
      txHash: HASH2,
      attestation: defaultAttestation("payment_refused_submitted"),
    }),
    buildProofRow({
      id: "proof_3",
      kind: "payment_refused_simulated",
      amountKobo: 245_000,
      sellerName: "Adaeze Fabrics",
      consentTier: "household_only",
      createdAt: T0,
    }),
  ];

  it("validates a clean archive and summarises submitted vs simulated", () => {
    expect(validateProofArchive(archive)).toEqual({ ok: true, errors: [] });
    const summary = summarizeProofArchive(archive);
    expect(summary).toMatchObject({
      totalRows: 3,
      submittedRows: 2,
      simulatedRows: 1,
      confirmedPayments: 1,
      confirmedKobo: 245_000,
      submittedRefusals: 1,
      simulatedRefusals: 1,
    });
  });

  it("rejects duplicate ids and reused hashes (no double-counted proof)", () => {
    expect(validateProofArchive([confirmed(), confirmed()]).ok).toBe(false);
    const reused = validateProofArchive([confirmed(), confirmed({ id: "proof_other" })]);
    expect(reused.ok).toBe(false);
    expect(reused.errors.join(" ")).toMatch(/reused/);
  });

  it("public view honours consent tiers", () => {
    expect(publicProofView(confirmed())?.sellerName).toBe("Adaeze Fabrics");
    expect(publicProofView(confirmed({ consentTier: "public_anonymous" }))?.sellerName).toBe(
      "Approved seller",
    );
    expect(publicProofView(confirmed({ consentTier: "household_only" }))).toBeNull();
  });
});
