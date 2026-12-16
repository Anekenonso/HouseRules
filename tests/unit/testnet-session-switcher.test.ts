import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decodeSessionJar,
  encodeSessionJar,
  findSessionJarEntry,
  mergeSessionJar,
  type SessionJarEntry,
} from "@/lib/testnet/session-jar";
import {
  decodeRecoveryChallenge,
  encodeRecoveryChallenge,
  newRecoveryChallenge,
  recoveryDigest,
  verifyRecoveryProof,
} from "@/lib/testnet/session-recovery";

const payer: SessionJarEntry = {
  householdId: "household-1",
  actorId: "payer-1",
  role: "payer",
  token: "p".repeat(43),
};
const spender: SessionJarEntry = {
  householdId: "household-1",
  actorId: "spender-1",
  role: "spender",
  token: "s".repeat(43),
};
const seller: SessionJarEntry = {
  householdId: "household-1",
  actorId: "seller-1",
  role: "seller",
  token: "t".repeat(43),
};

describe("testnet session jar", () => {
  it("preserves payer when spender and seller invites are accepted", () => {
    const afterSpender = mergeSessionJar([payer], [spender]);
    const afterSeller = mergeSessionJar(afterSpender, [seller]);
    expect(afterSeller.map((entry) => entry.role)).toEqual(["payer", "spender", "seller"]);
    expect(findSessionJarEntry(afterSeller, payer)?.token).toBe(payer.token);
  });

  it("round-trips through the cookie encoding and replaces only the same actor", () => {
    const refreshedPayer = { ...payer, token: "q".repeat(43) };
    const jar = mergeSessionJar([payer, spender], [refreshedPayer]);
    expect(decodeSessionJar(encodeSessionJar(jar))).toEqual([spender, refreshedPayer]);
    expect(decodeSessionJar("not-a-jar")).toEqual([]);
  });
});

describe("signer-proof session recovery", () => {
  it("accepts the enrolled PIN key and rejects another key or expired challenge", () => {
    const enrolled = generateKeyPairSync("ed25519");
    const stranger = generateKeyPairSync("ed25519");
    const publicJwk = enrolled.publicKey.export({ format: "jwk" }) as { x: string };
    const challenge = newRecoveryChallenge(
      { householdId: "household-1", actorId: "spender-1", role: "spender" },
      1_000,
    );
    const signer = { kind: "pin-ed25519" as const, publicKey: publicJwk.x };
    const signature = sign(null, recoveryDigest(challenge), enrolled.privateKey).toString("base64url");
    expect(
      verifyRecoveryProof({
        challenge,
        signer,
        proof: { kind: "pin-ed25519", signature },
        origin: "https://houserules-pay.vercel.app",
        nowMs: 2_000,
      }),
    ).toBe(true);
    expect(
      verifyRecoveryProof({
        challenge,
        signer,
        proof: {
          kind: "pin-ed25519",
          signature: sign(null, recoveryDigest(challenge), stranger.privateKey).toString("base64url"),
        },
        origin: "https://houserules-pay.vercel.app",
        nowMs: 2_000,
      }),
    ).toBe(false);
    expect(
      verifyRecoveryProof({
        challenge,
        signer,
        proof: { kind: "pin-ed25519", signature },
        origin: "https://houserules-pay.vercel.app",
        nowMs: challenge.expiresAt + 1,
      }),
    ).toBe(false);
    expect(decodeRecoveryChallenge(encodeRecoveryChallenge(challenge))).toEqual(challenge);
  });

  it("accepts a user-verified passkey assertion for the exact payer", () => {
    const enrolled = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = enrolled.publicKey.export({ format: "jwk" }) as { x: string; y: string };
    const rawPublicKey = Buffer.concat([
      Buffer.from([0x04]),
      Buffer.from(jwk.x, "base64url"),
      Buffer.from(jwk.y, "base64url"),
    ]);
    const credentialId = Buffer.from("credential-123456").toString("base64url");
    const challenge = newRecoveryChallenge(
      { householdId: "household-1", actorId: "payer-1", role: "payer" },
      1_000,
    );
    const authenticatorData = Buffer.concat([
      createHash("sha256").update("houserules-pay.vercel.app").digest(),
      Buffer.from([0x05, 0, 0, 0, 1]),
    ]);
    const clientDataJSON = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge: recoveryDigest(challenge).toString("base64url"),
        origin: "https://houserules-pay.vercel.app",
      }),
    );
    const signed = Buffer.concat([
      authenticatorData,
      createHash("sha256").update(clientDataJSON).digest(),
    ]);
    const signature = sign("sha256", signed, enrolled.privateKey);
    expect(
      verifyRecoveryProof({
        challenge,
        signer: {
          kind: "passkey",
          publicKey: rawPublicKey.toString("base64url"),
          credentialId,
        },
        proof: {
          kind: "passkey",
          credentialId,
          authenticatorData: authenticatorData.toString("base64url"),
          clientDataJSON: clientDataJSON.toString("base64url"),
          signature: signature.toString("base64url"),
        },
        origin: "https://houserules-pay.vercel.app",
        nowMs: 2_000,
      }),
    ).toBe(true);
  });
});
