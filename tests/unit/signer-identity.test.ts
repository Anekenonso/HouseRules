import { describe, expect, it } from "vitest";
import { bytesToBase64Url } from "@/lib/auth/passkey";
import {
  compactEcdsaSignature,
  contractSigner,
  validateSignerIdentity,
  webAuthnSignatureBytes,
} from "@/lib/auth/signer-identity";

const b64 = (bytes: Uint8Array) => bytesToBase64Url(bytes);

describe("signer identity", () => {
  it("accepts passkey and PIN identities, rejects wrong lengths", () => {
    const passkey = {
      kind: "passkey" as const,
      publicKey: b64(new Uint8Array([4, ...new Uint8Array(64).fill(1)])),
      credentialId: b64(new Uint8Array(16).fill(2)),
    };
    expect(validateSignerIdentity(passkey)).toEqual(passkey);
    expect(contractSigner(passkey)).toBeTruthy();
    expect(
      validateSignerIdentity({
        kind: "pin-ed25519",
        publicKey: b64(new Uint8Array(32).fill(3)),
      }).kind,
    ).toBe("pin-ed25519");
    expect(() =>
      validateSignerIdentity({ kind: "pin-ed25519", publicKey: b64(new Uint8Array(31)) }),
    ).toThrow(/32-byte/);
    expect(() =>
      validateSignerIdentity({ ...passkey, publicKey: b64(new Uint8Array(65)) }),
    ).toThrow(/65-byte/);
  });

  it("compacts DER ECDSA to low-S r||s", () => {
    // r=1, s=n-1 (high S) must become s=1.
    const der = new Uint8Array([
      0x30, 0x26, 0x02, 0x01, 0x01, 0x02, 0x21, 0x00,
      0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x00,
      0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      0xbc, 0xe6, 0xfa, 0xad, 0xa7, 0x17, 0x9e, 0x84,
      0xf3, 0xb9, 0xca, 0xc2, 0xfc, 0x63, 0x25, 0x50,
    ]);
    const compact = compactEcdsaSignature(der);
    expect(compact.length).toBe(64);
    expect(compact[31]).toBe(1);
    expect(compact[63]).toBe(1);
    expect(() => compactEcdsaSignature(new Uint8Array([1, 2, 3]))).toThrow(/malformed/);
  });

  it("encodes WebAuthnSigData as an ScMap XDR blob", () => {
    const der = new Uint8Array([0x30, 0x06, 0x02, 0x01, 0x01, 0x02, 0x01, 0x01]);
    const bytes = webAuthnSignatureBytes({
      authenticatorData: new Uint8Array(37).fill(1),
      clientDataJSON: new TextEncoder().encode("{}"),
      derSignature: der,
    });
    expect(bytes.length).toBeGreaterThan(100);
  });
});
