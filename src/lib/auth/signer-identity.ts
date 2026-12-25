/**
 * External-signer identity + auth-digest signing for the real household flow.
 *
 * Passkey: ES256 only. The on-chain WebAuthn verifier key data is the
 * 65-byte uncompressed P-256 public key followed by the credential id;
 * the signature bytes are XDR(WebAuthnSigData) with a compact low-S
 * ECDSA signature, matching smart-account-kit 0.11.1.
 * PIN: Ed25519 device key; verifier key data is the 32-byte public key
 * and signature bytes are the raw 64-byte signature over the auth digest.
 */
import { xdr } from "@stellar/stellar-sdk";
import {
  createEd25519Signer,
  createWebAuthnSigner,
  type AuthDigestSigner,
} from "smart-account-kit";
import { base64UrlToBytes, bytesToBase64Url } from "./passkey";
import { contracts, type SignerIdentity } from "@/lib/testnet/constants";

export function validateSignerIdentity(input: unknown): SignerIdentity {
  const v = input as Partial<SignerIdentity> | null;
  if (!v || (v.kind !== "passkey" && v.kind !== "pin-ed25519")) {
    throw new Error("signer kind must be passkey or pin-ed25519");
  }
  if (typeof v.publicKey !== "string") throw new Error("signer publicKey missing");
  const pub = base64UrlToBytes(v.publicKey);
  if (v.kind === "passkey") {
    if (pub.length !== 65 || pub[0] !== 0x04) {
      throw new Error("passkey public key must be 65-byte uncompressed P-256");
    }
    if (typeof v.credentialId !== "string" || base64UrlToBytes(v.credentialId).length < 8) {
      throw new Error("passkey credentialId missing");
    }
    return { kind: v.kind, publicKey: v.publicKey, credentialId: v.credentialId };
  }
  if (pub.length !== 32) throw new Error("PIN public key must be 32-byte Ed25519");
  return { kind: v.kind, publicKey: v.publicKey };
}

export function contractSigner(identity: SignerIdentity) {
  const checked = validateSignerIdentity(identity);
  return checked.kind === "passkey"
    ? createWebAuthnSigner(
        contracts().webauthnVerifier,
        base64UrlToBytes(checked.publicKey),
        base64UrlToBytes(checked.credentialId as string),
      )
    : createEd25519Signer(contracts().ed25519Verifier, base64UrlToBytes(checked.publicKey));
}

/** Extract the P-256 public key from a registration response (SPKI). */
export async function passkeyIdentityFromRegistration(
  credential: PublicKeyCredential,
): Promise<SignerIdentity> {
  const response = credential.response as AuthenticatorAttestationResponse & {
    getPublicKey?: () => ArrayBuffer | null;
    getPublicKeyAlgorithm?: () => number;
  };
  const alg = response.getPublicKeyAlgorithm?.();
  if (alg !== undefined && alg !== -7) {
    throw new Error(`passkey algorithm ${alg} is not ES256; use the PIN fallback`);
  }
  const spki = response.getPublicKey?.();
  if (!spki) throw new Error("phone did not return a passkey public key; use the PIN fallback");
  const imported = await crypto.subtle.importKey(
    "spki",
    spki,
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    [],
  );
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", imported));
  if (raw.length !== 65 || raw[0] !== 0x04) throw new Error("passkey public key is not P-256");
  return {
    kind: "passkey",
    publicKey: bytesToBase64Url(raw),
    credentialId: bytesToBase64Url(new Uint8Array(credential.rawId)),
  };
}

const P256_N = BigInt(
  "0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551",
);

function derInt(bytes: Uint8Array, label: string): bigint {
  if (bytes.length < 1 || bytes.length > 33) throw new Error(`malformed ECDSA ${label}`);
  if (bytes[0] & 0x80) throw new Error(`malformed ECDSA ${label}`);
  const value = BigInt(`0x${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`);
  if (value < 1n || value >= P256_N) throw new Error(`ECDSA ${label} out of range`);
  return value;
}

/** DER ECDSA signature -> 64-byte compact r||s with low S. */
export function compactEcdsaSignature(der: Uint8Array): Uint8Array {
  if (der.length < 8 || der[0] !== 0x30 || der[1] !== der.length - 2 || der[2] !== 0x02) {
    throw new Error("malformed DER ECDSA signature");
  }
  const rLen = der[3];
  const sTag = 4 + rLen;
  if (sTag + 2 > der.length || der[sTag] !== 0x02) throw new Error("malformed DER ECDSA signature");
  const sLen = der[sTag + 1];
  if (sTag + 2 + sLen !== der.length) throw new Error("malformed DER ECDSA signature");
  const r = derInt(der.subarray(4, 4 + rLen), "r");
  let s = derInt(der.subarray(sTag + 2), "s");
  if (s > P256_N / 2n) s = P256_N - s;
  const out = new Uint8Array(64);
  const write = (value: bigint, offset: number) => {
    let v = value;
    for (let i = 31; i >= 0; i--) {
      out[offset + i] = Number(v & 0xffn);
      v >>= 8n;
    }
  };
  write(r, 0);
  write(s, 32);
  return out;
}

export function webAuthnSignatureBytes(args: {
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  derSignature: Uint8Array;
}): Buffer {
  return Buffer.from(
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("authenticator_data"),
        val: xdr.ScVal.scvBytes(Buffer.from(args.authenticatorData)),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("client_data"),
        val: xdr.ScVal.scvBytes(Buffer.from(args.clientDataJSON)),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("signature"),
        val: xdr.ScVal.scvBytes(Buffer.from(compactEcdsaSignature(args.derSignature))),
      }),
    ]).toXdr(),
  );
}

/**
 * AuthDigestSigner backed by a live passkey ceremony. The auth digest is
 * the WebAuthn challenge, exactly as smart-account-kit does internally.
 */
export function passkeyAuthDigestSigner(args: {
  identity: SignerIdentity;
  rpId: string;
  origin: string;
}): AuthDigestSigner {
  const identity = validateSignerIdentity(args.identity);
  if (identity.kind !== "passkey") throw new Error("passkey signer requires passkey identity");
  return {
    signer: contractSigner(identity),
    async signAuthDigest(authDigest: Buffer) {
      const credential = (await navigator.credentials.get({
        publicKey: {
          challenge: Buffer.from(authDigest),
          rpId: args.rpId,
          userVerification: "required",
          timeout: 60_000,
          allowCredentials: [
            {
              type: "public-key",
              id: Buffer.from(base64UrlToBytes(identity.credentialId as string)),
              transports: ["internal"],
            },
          ],
        },
      })) as PublicKeyCredential | null;
      if (!credential) throw new Error("no passkey signature returned");
      const response = credential.response as AuthenticatorAssertionResponse;
      const clientData = new Uint8Array(response.clientDataJSON);
      const parsed = JSON.parse(new TextDecoder().decode(clientData)) as {
        type?: string;
        origin?: string;
        challenge?: string;
      };
      if (
        parsed.type !== "webauthn.get" ||
        parsed.origin !== args.origin ||
        parsed.challenge !== bytesToBase64Url(new Uint8Array(authDigest))
      ) {
        throw new Error("passkey assertion does not match this payment");
      }
      return webAuthnSignatureBytes({
        authenticatorData: new Uint8Array(response.authenticatorData),
        clientDataJSON: clientData,
        derSignature: new Uint8Array(response.signature),
      });
    },
  };
}

/** AuthDigestSigner backed by an unlocked PIN device key. */
export function pinAuthDigestSigner(args: {
  identity: SignerIdentity;
  sign: (data: Uint8Array) => Promise<Uint8Array>;
}): AuthDigestSigner {
  const identity = validateSignerIdentity(args.identity);
  if (identity.kind !== "pin-ed25519") throw new Error("PIN signer requires PIN identity");
  return {
    signer: contractSigner(identity),
    async signAuthDigest(authDigest: Buffer) {
      const signature = await args.sign(new Uint8Array(authDigest));
      if (signature.length !== 64) throw new Error("PIN signature must be 64 bytes");
      return Buffer.from(signature);
    },
  };
}
