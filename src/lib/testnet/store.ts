/** DB store for the real household flow (active network). Server-only. */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/lib/db/stores";
import { households, invites, members, proofRows, sellers, sessions } from "@/lib/db/schema";
import { validateSignerIdentity } from "@/lib/auth/signer-identity";
import { NETWORK, type SignerIdentity } from "./constants";

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export type ActorRole = "payer" | "spender" | "seller";

export interface SessionActor {
  householdId: string;
  actorId: string;
  role: ActorRole;
}

export async function createHousehold(
  database: Db,
  input: {
    firstName: string;
    capStroops: string;
    signer: SignerIdentity;
    pilotApproved?: boolean;
  },
) {
  const signer = validateSignerIdentity(input.signer);
  const householdId = randomUUID();
  const payerId = randomUUID();
  await database.insert(households).values({
    id: householdId,
    planTier: "family",
    status: "active",
    payerId,
    network: NETWORK.name,
    pilotApproved: input.pilotApproved ?? false,
    capStroops: input.capStroops,
    capWindowHours: 24,
    chainStatus: "draft",
  });
  await database.insert(members).values({
    id: payerId,
    householdId,
    role: "payer",
    firstName: input.firstName,
    status: "active",
    joinedAt: new Date(),
    signerKind: signer.kind,
    signerPublicKey: signer.publicKey,
    credentialId: signer.credentialId ?? null,
  });
  return { householdId, payerId };
}

export async function createSession(
  database: Db,
  actor: SessionActor,
): Promise<string> {
  const token = newToken();
  await database.insert(sessions).values({
    id: randomUUID(),
    householdId: actor.householdId,
    actorId: actor.actorId,
    role: actor.role,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  });
  return token;
}

export async function getSession(
  database: Db,
  token: string | undefined,
): Promise<SessionActor | null> {
  if (!token) return null;
  const rows = await database
    .select()
    .from(sessions)
    .where(eq(sessions.tokenHash, hashToken(token)))
    .limit(1);
  const row = rows[0];
  if (!row || row.expiresAt.getTime() <= Date.now()) return null;
  return { householdId: row.householdId, actorId: row.actorId, role: row.role };
}

/**
 * Household bundle. Signer material is role-scoped (F-09): a viewer
 * only receives their own credentialId/signerPublicKey; the payer
 * additionally receives the spender's (needed to build pause/resume
 * admin envelopes). `viewer === null` strips all signer material
 * (unauthenticated invite preview). Omitting `viewer` is internal
 * server use only — never serialize that result to a client.
 */
export async function getBundle(
  database: Db,
  householdId: string,
  viewer?: SessionActor | null,
) {
  const [householdRows, memberRows, sellerRows, inviteRows, proofKindRows] = await Promise.all([
    database.select().from(households).where(eq(households.id, householdId)).limit(1),
    database.select().from(members).where(eq(members.householdId, householdId)),
    database.select().from(sellers).where(eq(sellers.householdId, householdId)),
    database.select().from(invites).where(eq(invites.householdId, householdId)),
    database
      .select({ kind: proofRows.kind })
      .from(proofRows)
      .where(and(eq(proofRows.householdId, householdId), eq(proofRows.network, NETWORK.name))),
  ]);
  const household = householdRows[0];
  if (!household) return null;
  const scopeMember = (member: (typeof memberRows)[number]) => {
    if (viewer === undefined) return member;
    const own = viewer !== null && viewer.actorId === member.id;
    const payerViewingSpender =
      viewer?.role === "payer" && member.role === "spender";
    return own || payerViewingSpender
      ? member
      : { ...member, signerPublicKey: null, credentialId: null };
  };
  const scopeSeller = (seller: (typeof sellerRows)[number]) => {
    if (viewer === undefined) return seller;
    const own = viewer !== null && viewer.actorId === seller.id;
    return own ? seller : { ...seller, signerPublicKey: null, credentialId: null };
  };
  return {
    household,
    members: memberRows.map(scopeMember),
    sellers: sellerRows.map(scopeSeller),
    invites: inviteRows.map(({ tokenHash: _tokenHash, ...invite }) => invite),
    activity: {
      paymentCount: proofKindRows.filter((row) => row.kind === "payment").length,
      refusalCount: proofKindRows.filter((row) => row.kind === "recorded_refusal").length,
    },
  };
}

export async function createInvite(
  database: Db,
  input: {
    householdId: string;
    role: "spender" | "seller";
    firstName: string;
  },
) {
  const token = newToken();
  const inviteId = randomUUID();
  let memberId: string | null = null;
  let sellerId: string | null = null;
  if (input.role === "spender") {
    memberId = randomUUID();
    await database.insert(members).values({
      id: memberId,
      householdId: input.householdId,
      role: "spender",
      firstName: input.firstName,
      status: "invited",
    });
  } else {
    sellerId = randomUUID();
    await database.insert(sellers).values({
      id: sellerId,
      householdId: input.householdId,
      displayName: input.firstName,
      kind: "digital",
      status: "cooling",
      firstPaymentCapKobo: 100_000,
      coolingUntil: new Date(Date.now() + 60_000),
    });
  }
  await database.insert(invites).values({
    id: inviteId,
    householdId: input.householdId,
    role: input.role,
    memberId,
    sellerId,
    tokenHash: hashToken(token),
    status: "pending",
    expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
  });
  return { inviteId, memberId, sellerId, token };
}

export async function getInvite(database: Db, token: string) {
  const rows = await database
    .select()
    .from(invites)
    .where(eq(invites.tokenHash, hashToken(token)))
    .limit(1);
  const invite = rows[0];
  if (!invite || invite.status !== "pending" || invite.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  return invite;
}

export async function acceptInvite(
  database: Db,
  input: { token: string; signer: SignerIdentity; claimAddress?: string },
): Promise<SessionActor> {
  const invite = await getInvite(database, input.token);
  if (!invite) throw new Error("invite is invalid, expired, or already used");
  const signer = validateSignerIdentity(input.signer);
  const now = new Date();
  let actorId: string;
  if (invite.role === "spender") {
    if (!invite.memberId) throw new Error("spender invite is incomplete");
    actorId = invite.memberId;
    await database
      .update(members)
      .set({
        status: "active",
        joinedAt: now,
        statusChangedAt: now,
        signerKind: signer.kind,
        signerPublicKey: signer.publicKey,
        credentialId: signer.credentialId ?? null,
      })
      .where(eq(members.id, actorId));
  } else {
    if (!invite.sellerId) throw new Error("seller invite is incomplete");
    if (!input.claimAddress) throw new Error("seller claim address missing");
    actorId = invite.sellerId;
    await database
      .update(sellers)
      .set({
        status: "approved",
        claimEnrolled: true,
        claimAddress: input.claimAddress,
        signerKind: signer.kind,
        signerPublicKey: signer.publicKey,
        credentialId: signer.credentialId ?? null,
      })
      .where(eq(sellers.id, actorId));
  }
  await database
    .update(invites)
    .set({ status: "accepted", acceptedAt: now })
    .where(and(eq(invites.id, invite.id), eq(invites.status, "pending")));
  return { householdId: invite.householdId, actorId, role: invite.role };
}
