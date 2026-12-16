import { describe, expect, it } from "vitest";
import { Keypair, xdr } from "@stellar/stellar-sdk";
import { createDelegatedSigner, createEd25519Signer } from "smart-account-kit";
import {
  accountContextKey,
  contractCodeKey,
  contractInstanceKey,
  externalVerifierOf,
  mergeSorobanData,
} from "@/lib/stellar/refusal-footprint";
import { MAX_FEE_STROOPS } from "@/lib/stellar/payment";

const ACCOUNT = "CCK3KUZYDDINYJ62GGIO3PFXWIMGELKUACIB6NTP5XNI2E2KLOMCIPA5";
const GUARD = "CB35EQNL2TBNADVRKGUQC7UD35DAGKBALCNAVWVI756WK3KT5ZHD54CB";
const SPENDING = "CCC4SB7Q64CR6UBKZ2VW4BQCPZJBER6CZONRMBNVHX6DP2LVUJ3AJZ3Q";
const VERIFIER = "CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4";
const VERIFIER_WASM =
  "60e8798db610bdaf3370d39ebda56ee1dc2c15ce1c3a9e28b528bfa24a06b477";

function data(args: {
  readOnly?: xdr.LedgerKey[];
  readWrite?: xdr.LedgerKey[];
  instructions?: number;
  diskReadBytes?: number;
  writeBytes?: number;
  resourceFee?: bigint;
}): xdr.SorobanTransactionData {
  return new xdr.SorobanTransactionData({
    ext: xdr.SorobanTransactionDataExt.v0(),
    resources: new xdr.SorobanResources({
      footprint: new xdr.LedgerFootprint({
        readOnly: args.readOnly ?? [],
        readWrite: args.readWrite ?? [],
      }),
      instructions: args.instructions ?? 1_000_000,
      diskReadBytes: args.diskReadBytes ?? 116,
      writeBytes: args.writeBytes ?? 412,
    }),
    resourceFee: args.resourceFee ?? 465_188n,
  });
}

const encoded = (keys: xdr.LedgerKey[]) => keys.map((k) => k.toXdr("base64"));

describe("mergeSorobanData", () => {
  it("unions footprints, dedupes, and read-write wins over read-only", () => {
    const spendingKey = accountContextKey(SPENDING, ACCOUNT, 1);
    const merged = mergeSorobanData(
      [
        data({ readOnly: [contractInstanceKey(ACCOUNT)] }),
        data({
          readOnly: [
            contractInstanceKey(ACCOUNT),
            accountContextKey(GUARD, ACCOUNT, 1),
            spendingKey,
          ],
        }),
      ],
      {
        extraReadOnly: [contractInstanceKey(VERIFIER), contractCodeKey(VERIFIER_WASM)],
        extraReadWrite: [spendingKey],
      },
    );
    const readOnly = encoded(merged.resources.footprint.readOnly);
    const readWrite = encoded(merged.resources.footprint.readWrite);
    expect(readOnly).toContain(contractInstanceKey(ACCOUNT).toXdr("base64"));
    expect(readOnly).toContain(accountContextKey(GUARD, ACCOUNT, 1).toXdr("base64"));
    expect(readOnly).toContain(contractInstanceKey(VERIFIER).toXdr("base64"));
    expect(readOnly).toContain(contractCodeKey(VERIFIER_WASM).toXdr("base64"));
    expect(readWrite).toEqual([spendingKey.toXdr("base64")]);
    expect(readOnly).not.toContain(spendingKey.toXdr("base64"));
    expect(new Set(readOnly).size).toBe(readOnly.length);
  });

  it("declares generous resources but keeps the envelope fee within the relayer cap", () => {
    // Austin's 2026-12-16 probe: recording sim resourceFee 465,188 and
    // 1,873,491 instructions; three auth read sims add ~23k fee.
    const merged = mergeSorobanData([
      data({ instructions: 1_873_491, resourceFee: 465_188n }),
      data({ instructions: 1_095_507, resourceFee: 8_691n }),
      data({ instructions: 593_058, resourceFee: 7_020n }),
      data({ instructions: 610_639, resourceFee: 7_684n }),
    ]);
    // Successful payment needed 4,225,602 instructions.
    expect(merged.resources.instructions).toBeGreaterThan(4_225_602);
    expect(merged.resources.diskReadBytes).toBeGreaterThan(116);
    expect(merged.resources.writeBytes).toBeGreaterThan(884);
    expect(1_000_000n + merged.resourceFee).toBeLessThanOrEqual(MAX_FEE_STROOPS);
  });

  it("refuses to assemble with no footprint source", () => {
    expect(() => mergeSorobanData([])).toThrow(/no footprint source/);
  });
});

describe("externalVerifierOf", () => {
  it("extracts the verifier from an External signer", () => {
    const signer = createEd25519Signer(VERIFIER, new Uint8Array(32));
    expect(externalVerifierOf(signer)).toBe(VERIFIER);
  });

  it("returns null for a Delegated signer", () => {
    const signer = createDelegatedSigner(Keypair.random().publicKey());
    expect(externalVerifierOf(signer)).toBeNull();
  });
});

describe("accountContextKey", () => {
  it("matches the policy storage key shape AccountContext(account, rule)", () => {
    const key = accountContextKey(GUARD, ACCOUNT, 1);
    const roundTripped = xdr.LedgerKey.fromXdr(key.toXdr());
    expect(roundTripped.toXdr("base64")).toBe(key.toXdr("base64"));
    expect(JSON.stringify(key)).toContain("AccountContext");
  });
});
