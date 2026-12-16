import { xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { refusalCodeFromDiagnostics } from "@/lib/stellar/relayer";

/**
 * Regression: rpc.Server.getTransaction returns diagnosticEventsXdr as
 * parsed xdr.DiagnosticEvent objects, not base64 strings. Casting them
 * to string[] made decoding throw, so submitted refusals (4108/3221)
 * archived no proof row while the UI still claimed they had.
 */
function diagnosticEvent(code: number): xdr.DiagnosticEvent {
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

describe("refusalCodeFromDiagnostics", () => {
  it("decodes parsed DiagnosticEvent objects (the SDK getTransaction shape)", () => {
    expect(refusalCodeFromDiagnostics([diagnosticEvent(4108)])).toBe(4108);
    expect(refusalCodeFromDiagnostics([diagnosticEvent(3221)])).toBe(3221);
  });

  it("decodes base64 DiagnosticEvent and ContractEvent strings", () => {
    const diagnostic = diagnosticEvent(4108);
    expect(
      refusalCodeFromDiagnostics([diagnostic.toXDR("base64")]),
    ).toBe(4108);
    expect(
      refusalCodeFromDiagnostics([diagnostic.event.toXDR("base64")]),
    ).toBe(4108);
  });

  it("decodes nested contract-event arrays (events.contractEventsXdr shape)", () => {
    expect(
      refusalCodeFromDiagnostics([[diagnosticEvent(3221).event]]),
    ).toBe(3221);
  });

  it("prefers a known refusal code over an unrelated contract error", () => {
    expect(
      refusalCodeFromDiagnostics([
        diagnosticEvent(13),
        diagnosticEvent(4108),
      ]),
    ).toBe(4108);
  });

  it("returns an unknown contract code undecoded rather than guessing", () => {
    expect(refusalCodeFromDiagnostics([diagnosticEvent(13)])).toBe(13);
  });

  it("reads explicit diagnostic text and tolerates garbage", () => {
    expect(
      refusalCodeFromDiagnostics(["Error(Contract, #3221)"]),
    ).toBe(3221);
    expect(refusalCodeFromDiagnostics(undefined)).toBeNull();
    expect(refusalCodeFromDiagnostics(null)).toBeNull();
    expect(refusalCodeFromDiagnostics([])).toBeNull();
    expect(
      refusalCodeFromDiagnostics(["not xdr", 42, null, { type: "scvVoid" }]),
    ).toBeNull();
  });
});
