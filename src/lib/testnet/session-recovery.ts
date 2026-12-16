/**
 * Signer-proof session recovery for same-phone role rehearsal.
 *
 * If a browser lost a role cookie (for example the old single-session
 * cookie was overwritten by invite acceptance), the enrolled signer on
 * that phone can prove possession and receive a fresh session for that
 * exact actor. A current session in the same household is also required
 * by the API route, so this is not an unauthenticated account lookup.
 */
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { validateSignerIdentity } from "@/lib/auth/signer-identity";
import type { SignerIdentity } from "./constants";
import type { SessionRole } from "./session-jar";

export interface RecoveryChallenge {
  householdId: string;
  actorId: string;
  role: SessionRole;
  challenge: string;
  expiresAt: number;
}

export type RecoveryProof =
  | { kind: "pin-ed25519"; signature: string }
  | {
      kind: "passkey";
      credentialId: string;
      authenticatorData: string;
      clientDataJSON: string;
      signature: string;
    };

export const RECOVERY_CHALLENGE_TTL_MS = 5 * 60 * 1000;

export function newRecoveryChallenge(
  target: Pick<RecoveryChallenge, "householdId" | "actorId" | "role">,
  nowMs = Date.now(),
): RecoveryChallenge {
  return {
    ...target,
    challenge: randomBytes(32).toString("base64url"),
    expiresAt: nowMs + RECOVERY_CHALLENGE_TTL_MS,
  };
}

export function encodeRecoveryChallenge(challenge: RecoveryChallenge): string {
  return Buffer.from(JSON.stringify(challenge), "utf8").toString("base64url");
}

export function decodeRecoveryChallenge(value: string | undefined | null): RecoveryChallenge | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<RecoveryChallenge>;
    if (
      typeof parsed.householdId !== "string" ||
      typeof parsed.actorId !== "string" ||
      (parsed.role !== "payer" && parsed.role !== "spender" && parsed.role !== "seller") ||
      typeof parsed.challenge !== "string" ||
      !/^[A-Za-z0-9_-]{32,80}$/.test(parsed.challenge) ||
      typeof parsed.expiresAt !== "number"
    ) {
      return null;
    }
    return parsed as RecoveryChallenge;
  } catch {
    return null;
  }
}

/** Canonical bytes the phone signs; includes target so proofs cannot move roles. */
export function recoveryDigest(challenge: RecoveryChallenge): Buffer {
  const message = [
    "HouseRules testnet session recovery",
    `Household: ${challenge.householdId}`,
    `Actor: ${challenge.actorId}`,
    `Role: ${challenge.role}`,
    `Challenge: ${challenge.challenge}`,
    `Expires: ${challenge.expiresAt}`,
  ].join("\n");
  return createHash("sha256").update(message).digest();
}

function b64u(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("proof is not base64url");
  return Buffer.from(value, "base64url");
}

function verifyPinProof(args: {
  signer: SignerIdentity;
  digest: Buffer;
  proof: Extract<RecoveryProof, { kind: "pin-ed25519" }>;
}): boolean {
  const signature = b64u(args.proof.signature);
  if (signature.length !== 64) return false;
  const key = createPublicKey({
    key: { kty: "OKP", crv: "Ed25519", x: args.signer.publicKey },
    format: "jwk",
  });
  return verify(null, args.digest, key, signature);
}

function verifyPasskeyProof(args: {
  signer: SignerIdentity;
  digest: Buffer;
  proof: Extract<RecoveryProof, { kind: "passkey" }>;
  origin: string;
}): boolean {
  if (args.proof.credentialId !== args.signer.credentialId) return false;
  const origin = new URL(args.origin);
  const rpId = origin.hostname.toLowerCase();
  if (rpId !== "houserules-pay.vercel.app" && rpId !== "localhost" && rpId !== "127.0.0.1") {
    return false;
  }
  const authenticatorData = b64u(args.proof.authenticatorData);
  const clientDataJSON = b64u(args.proof.clientDataJSON);
  const signature = b64u(args.proof.signature);
  if (authenticatorData.length < 37) return false;

  const expectedRpHash = createHash("sha256").update(rpId).digest();
  if (!authenticatorData.subarray(0, 32).equals(expectedRpHash)) return false;
  const flags = authenticatorData[32];
  // User presence + user verification are both required for recovery.
  if ((flags & 0x01) === 0 || (flags & 0x04) === 0) return false;

  const clientData = JSON.parse(clientDataJSON.toString("utf8")) as {
    type?: string;
    challenge?: string;
    origin?: string;
  };
  if (
    clientData.type !== "webauthn.get" ||
    clientData.challenge !== args.digest.toString("base64url") ||
    clientData.origin !== origin.origin
  ) {
    return false;
  }

  const rawPublicKey = b64u(args.signer.publicKey);
  if (rawPublicKey.length !== 65 || rawPublicKey[0] !== 0x04) return false;
  const key = createPublicKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: rawPublicKey.subarray(1, 33).toString("base64url"),
      y: rawPublicKey.subarray(33, 65).toString("base64url"),
    },
    format: "jwk",
  });
  const signed = Buffer.concat([
    authenticatorData,
    createHash("sha256").update(clientDataJSON).digest(),
  ]);
  return verify("sha256", signed, key, signature);
}

export function verifyRecoveryProof(args: {
  challenge: RecoveryChallenge;
  signer: SignerIdentity;
  proof: RecoveryProof;
  origin: string;
  nowMs?: number;
}): boolean {
  try {
    if (args.challenge.expiresAt <= (args.nowMs ?? Date.now())) return false;
    const signer = validateSignerIdentity(args.signer);
    if (signer.kind !== args.proof.kind) return false;
    const digest = recoveryDigest(args.challenge);
    return args.proof.kind === "pin-ed25519"
      ? verifyPinProof({ signer, digest, proof: args.proof })
      : verifyPasskeyProof({ signer, digest, proof: args.proof, origin: args.origin });
  } catch {
    return false;
  }
}
