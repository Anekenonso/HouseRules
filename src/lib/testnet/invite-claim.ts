/**
 * Atomic invite claim (security audit F-01, docs/MAINNET-SECURITY-OPS.md).
 *
 * The old accept flow read the invite, spent sponsor funds creating the
 * seller claim account, and only then marked the invite accepted — with
 * the conditional update's result unchecked. Concurrent accepts of the
 * same link could each pass the read, each create a sponsor-funded
 * account (2 XLM), and overwrite the enrolled signer/claim address.
 *
 * Here the invite row itself is the lock: one conditional UPDATE flips
 * pending -> accepted only while unexpired, and exactly one caller wins
 * the RETURNING row. Sponsor spend and signer enrolment happen only for
 * the winner. If a later step fails, the winner releases the claim back
 * to pending (same acceptedAt stamp) so the invitee can retry; a claim
 * that finalised enrolment is never released.
 */
import { and, eq, gt } from "drizzle-orm";
import { validateSignerIdentity } from "@/lib/auth/signer-identity";
import type { Db } from "@/lib/db/stores";
import { invites, members, sellers } from "@/lib/db/schema";
import type { SignerIdentity } from "./constants";
import { hashToken, type SessionActor } from "./store";

export type InviteRow = typeof invites.$inferSelect;

/**
 * Claim an invite exactly once. Returns the claimed row for the single
 * winner, null for everyone else (invalid, expired, or already used —
 * deliberately indistinguishable).
 */
export async function claimInvite(
  database: Db,
  token: string,
): Promise<InviteRow | null> {
  const now = new Date();
  const claimed = await database
    .update(invites)
    .set({ status: "accepted", acceptedAt: now })
    .where(
      and(
        eq(invites.tokenHash, hashToken(token)),
        eq(invites.status, "pending"),
        gt(invites.expiresAt, now),
      ),
    )
    .returning();
  return claimed[0] ?? null;
}

/**
 * Undo a claim whose enrolment did not finalise (e.g. sponsor account
 * creation failed), so the invitee can retry the same link. Guarded by
 * the claim's acceptedAt stamp: a finalised or re-claimed invite is
 * never reopened by a stale release.
 */
export async function releaseInviteClaim(
  database: Db,
  invite: InviteRow,
): Promise<void> {
  if (!invite.acceptedAt) return;
  await database
    .update(invites)
    .set({ status: "pending", acceptedAt: null })
    .where(
      and(
        eq(invites.id, invite.id),
        eq(invites.status, "accepted"),
        eq(invites.acceptedAt, invite.acceptedAt),
      ),
    );
}

/** Enrol the claimed invite's signer. Winner-only; call after claim. */
export async function finalizeInviteAccept(
  database: Db,
  invite: InviteRow,
  input: { signer: SignerIdentity; claimAddress?: string },
): Promise<SessionActor> {
  const signer = validateSignerIdentity(input.signer);
  const now = new Date();
  if (invite.role === "spender") {
    if (!invite.memberId) throw new Error("spender invite is incomplete");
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
      .where(eq(members.id, invite.memberId));
    return { householdId: invite.householdId, actorId: invite.memberId, role: "spender" };
  }
  if (!invite.sellerId) throw new Error("seller invite is incomplete");
  if (!input.claimAddress) throw new Error("seller claim address missing");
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
    .where(eq(sellers.id, invite.sellerId));
  return { householdId: invite.householdId, actorId: invite.sellerId, role: "seller" };
}
