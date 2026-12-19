import { StrKey } from "@stellar/stellar-sdk";
import { NETWORK } from "@/lib/testnet/constants";
import { z } from "zod";
import { createSellerClaimAccount } from "@/lib/testnet/chain-server";
import { acceptInvite, createSession, getBundle, getInvite } from "@/lib/testnet/store";
import { assertSellerClaimWithinDailyCap } from "@/lib/security/pilot";
import { errorJson, json, readJsonBody, networkGuard } from "../../../_shared";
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
});

export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  try {
    const body = bodySchema.parse(parsed.body);
    const databaseClient = database();
    const invite = await getInvite(databaseClient, body.token);
    if (!invite) return errorJson(404, "invite_invalid", "invite is invalid, expired, or already used");
    if (invite.role === "seller") {
      if (body.signer.kind !== "pin-ed25519") {
        throw new Error("seller setup needs a PIN on this phone so payments can be received");
      }
      if (!body.claimAddress || !StrKey.isValidEd25519PublicKey(body.claimAddress)) {
        throw new Error("seller receiving address is invalid");
      }
      const expected = StrKey.encodeEd25519PublicKey(Buffer.from(body.signer.publicKey, "base64url"));
      if (expected !== body.claimAddress) throw new Error("seller receiving address does not match this phone PIN");
      await assertSellerClaimWithinDailyCap(databaseClient);
      await createSellerClaimAccount(body.claimAddress);
    }
    const preserved = await resolveSessionEntry(request).catch(() => null);
    const actor = await acceptInvite(databaseClient, body);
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
    return errorJson(400, "invite_accept_failed", error instanceof Error ? error.message : "failed");
  }
}
