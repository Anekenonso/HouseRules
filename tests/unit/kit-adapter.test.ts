import { describe, expect, it } from "vitest";
import { Keypair, Networks, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  authPayloadScVal, houseRulesKitConfig, policiesMapScVal,
  recipientGuardParamsScVal,
} from "@/lib/stellar/kit-adapter";

const WASM = "f433bcddac259064a0af1288ebb12cbbc87c07eaeb5a4dcc9796f58c6a466cf3";
const GUARD = "CB35EQNL2TBNADVRKGUQC7UD35DAGKBALCNAVWVI756WK3KT5ZHD54CB";

describe("houseRulesKitConfig", () => {
  it("maps the self-built WASM to preimage-v1 and accepts it", () => {
    const c = houseRulesKitConfig({
      rpcUrl: "https://soroban-testnet.stellar.org",
      networkPassphrase: Networks.TESTNET,
      accountWasmHash: WASM.toUpperCase(),
      webauthnVerifierAddress: GUARD,
    });
    expect(c.authDigestSchemes).toEqual({ [WASM]: "preimage-v1" });
    expect(c.acceptedWasmHashes).toEqual([WASM]);
    expect(c.acceptedBirthWasmHashes).toEqual([WASM]);
    expect(c.signatureExpirationLedgers).toBe(12);
  });
});

describe("encoders", () => {
  it("guard params encode recipients with void muxed_id", () => {
    const seller = Keypair.random().publicKey();
    const v = recipientGuardParamsScVal([{ address: seller }]);
    expect(xdr.ScVal.fromXdr(v.toXdr()).type).toBe("scvMap");
  });
  it("auth payload binds rule ids and delegated signer", () => {
    const spender = Keypair.random().publicKey();
    const v = authPayloadScVal([1], [spender]);
    const native = scValToNative(v) as Record<string, unknown>;
    expect(Object.keys(native).sort()).toEqual(["context_rule_ids", "signers"]);
  });
  it("policies map is host-sorted regardless of insertion order", () => {
    const a = policiesMapScVal(new Map([
      [GUARD, xdr.ScVal.scvVoid()],
      ["CCC4SB7Q64CR6UBKZ2VW4BQCPZJBER6CZONRMBNVHX6DP2LVUJ3AJZ3Q", xdr.ScVal.scvVoid()],
    ]));
    const b = policiesMapScVal(new Map([
      ["CCC4SB7Q64CR6UBKZ2VW4BQCPZJBER6CZONRMBNVHX6DP2LVUJ3AJZ3Q", xdr.ScVal.scvVoid()],
      [GUARD, xdr.ScVal.scvVoid()],
    ]));
    expect(a.toXdr("base64")).toBe(b.toXdr("base64"));
  });
});
