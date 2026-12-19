import { StrKey } from "@stellar/stellar-sdk";
import { NETWORK } from "@/lib/testnet/constants";
import { z } from "zod";
import { houseRulesPaused, checkSameOrigin, readJsonBodyLimited } from "@/lib/ops/guards";
import {
  createSellerClaimAccount,
  submitSellerClaimSandwich,
} from "@/lib/testnet/chain-server";
import {
  claimInvite,
  finalizeInviteAccept,
  releaseInviteClaim,
} from "@/lib/testnet/invite-claim";
import { assertSellerClaimWithinDailyCap } from "@/lib/security/pilot";
import { createSession, getBundle } from "@/lib/testnet/store";
import { errorJson, json, networkGuard } from "../../../_shared";
import { database, resolveSessionEntry, withSession } from "../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  token: z.string().min(20),
  signer: z.object({
    kind: z.enum(["passkey", "pin-ed25519"]),
    publicKey: z.string(),
    credentialId: z.string().optional(),
  }),
  claimAddress: z.string().optional(),
  claimEnvelopeXdr: z.string().min(40).max(200_000).optional(),
});

/**
 * Accept an invite exactly once. The invite row is claimed atomically
 * BEFORE any sponsor spend, so concurrent accepts of the same link
 * cannot each create a sponsor-funded seller account or overwrite the
 * enrolled signer (audit F-01). A failed enrolment releases the claim
 * so the invitee can retry; the token itself is never echoed back.
 */
export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  if (houseRulesPaused()) {
    return errorJson(503, "paused", "HouseRules is paused for maintenance; nothing was accepted");
  }
  const origin = checkSameOrigin(request);
  if (!origin.ok) return errorJson(403, origin.code, origin.message);
  const parsed = await readJsonBodyLimited(request);
  if (!parsed.ok) return errorJson(parsed.status, parsed.code, parsed.message);
  let claimed: Awaited<ReturnType<typeof claimInvite>> = null;
  let finalized = false;
  try {
    const body = bodySchema.parse(parsed.body);
    if (body.signer.kind === "pin-ed25519" && body.claimAddress) {
      if (!StrKey.isValidEd25519PublicKey(body.claimAddress)) {
        throw new Error("seller receiving address is invalid");
      }
      const expected = StrKey.encodeEd25519PublicKey(Buffer.from(body.signer.publicKey, "base64url"));
      if (expected !== body.claimAddress) throw new Error("seller receiving address does not match this phone PIN");
    }
    const databaseClient = database();
    claimed = await claimInvite(databaseClient, body.token);
    if (!claimed) return errorJson(404, "invite_invalid", "invite is invalid, expired, or already used");
    if (claimed.role === "seller") {
      if (body.signer.kind !== "pin-ed25519") {
        throw new Error("seller setup needs a PIN on this phone so payments can be received");
      }
      if (!body.claimAddress || !StrKey.isValidEd25519PublicKey(body.claimAddress)) {
        throw new Error("seller receiving address is invalid");
      }
      await assertSellerClaimWithinDailyCap(databaseClient);
      if (body.claimEnvelopeXdr) {
        // Sponsored sandwich: seller signed on her phone, holds 0 XLM,
        // USDC trustline included. Validated exact-shape server-side.
        await submitSellerClaimSandwich(body.claimEnvelopeXdr, body.claimAddress);
      } else {
        await createSellerClaimAccount(body.claimAddress);
      }
    }
    const preserved = await resolveSessionEntry(request).catch(() => null);
    const actor = await finalizeInviteAccept(databaseClient, claimed, body);
    finalized = true;
    const token = await createSession(databaseClient, actor);
    return withSession(
      json({
        ok: true,
        network: NETWORK.name,
        actor,
        bundle: await getBundle(databaseClient, actor.householdId, actor),
      }),
      { ...actor, token },
      request,
      preserved,
    );
  } catch (error) {
    if (claimed && !finalized) {
      await releaseInviteClaim(database(), claimed).catch(() => undefined);
    }
    return errorJson(400, "invite_accept_failed", error instanceof Error ? error.message : "failed");
  }
}
