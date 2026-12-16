import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
// The backfill script is standalone .mjs (no TS build step for Austin).
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore -- untyped .mjs helper exports
import {
  USDC_SAC,
  buildProofRow,
  collectDiagnosticErrors,
  decodeTransferOperation,
  refusalCodeFromDiagnostics,
  resolveDatabaseEnv,
} from "../../scripts/backfill-refusal-proof.mjs";

const SMART_ACCOUNT = "CCK3KUZYDDINYJ62GGIO3PFXWIMGELKUACIB6NTP5XNI2E2KLOMCIPA5";
const SELLER = "GD3CBTKDDLEV2MRX2S3B2PLUEPMPWVWUK4JWR6FZCJORPNXJPKASTVZJ";
const HASH = "af5e5b450157b9c0572507e9da513ecddb6d88bad33d26a001c2c0e8f6710df6";

function diagnosticEvent(code: number) {
  return new xdr.DiagnosticEvent({
    inSuccessfulContractCall: false,
    event: new xdr.ContractEvent({
      ext: xdr.ExtensionPoint.v0(),
      contractId: null,
      type: xdr.ContractEventType.diagnostic,
      body: xdr.ContractEventBody.v0(
        new xdr.ContractEventV0({
          topics: [xdr.ScVal.scvSymbol("error")],
          data: xdr.ScVal.scvError(xdr.ScError.sceContract(code)),
        }),
      ),
    }),
  });
}

describe("backfill refusal proof helpers", () => {
  it("decodes known codes from parsed events; unknown/host errors stay null", () => {
    expect(refusalCodeFromDiagnostics([diagnosticEvent(4108)])).toBe(4108);
    expect(refusalCodeFromDiagnostics([diagnosticEvent(13)])).toBeNull();
    const storage = {
      type: "sceStorage",
      code: { name: "scecExceededLimit" },
    };
    expect(refusalCodeFromDiagnostics([storage])).toBeNull();
    expect(collectDiagnosticErrors([storage]).hostErrors).toEqual([
      "sceStorage:scecExceededLimit",
    ]);
  });

  it("decodes a USDC SAC transfer operation", () => {
    const op = {
      type: "invokeHostFunction",
      func: {
        type: "hostFunctionTypeInvokeContract",
        invokeContract: {
          contractAddress: Address.fromString(USDC_SAC).toScAddress(),
          functionName: "transfer",
          args: [
            nativeToScVal(SMART_ACCOUNT, { type: "address" }),
            nativeToScVal(SELLER, { type: "address" }),
            nativeToScVal(21_000_000n, { type: "i128" }),
          ],
        },
      },
    };
    expect(decodeTransferOperation(op)).toEqual({
      from: SMART_ACCOUNT,
      to: SELLER,
      token: USDC_SAC,
      amountStroops: "21000000",
    });
    expect(decodeTransferOperation({ type: "payment" })).toBeNull();
  });

  it("builds an idempotent null-code row labelled reason-not-decoded", () => {
    const row = buildProofRow({
      intent: {
        tx_hash: HASH,
        household_id: "household-1",
        amount_kobo: 315_000,
        seller_display_name: "Mama Ebuka Store",
      },
      ledger: 6280210,
      createdAtIso: "2026-12-16T12:38:24.000Z",
      transfer: {
        from: SMART_ACCOUNT,
        to: SELLER,
        token: USDC_SAC,
        amountStroops: "21000000",
      },
      refusalCode: null,
    });
    expect(row.id).toBe(`proof_${HASH.slice(0, 32)}`);
    expect(row.kind).toBe("recorded_refusal");
    expect(row.refusal_code).toBeNull();
    expect(row.attestation).toContain("reason not decoded");
    expect(row.attestation.length).toBeLessThanOrEqual(280);
  });

  it("resolves the database env by name without exposing the value", () => {
    const resolved = resolveDatabaseEnv({
      HOUSERULES_DB_DATABASE_URL_UNPOOLED: "postgres://user:pass@host/db",
    } as unknown as NodeJS.ProcessEnv);
    expect(resolved.source).toBe("HOUSERULES_DB_DATABASE_URL_UNPOOLED");
    expect(
      resolveDatabaseEnv({ DATABASE_URL: "not-a-url" } as unknown as NodeJS.ProcessEnv),
    ).toEqual({
      url: null,
      source: null,
    });
  });
});
