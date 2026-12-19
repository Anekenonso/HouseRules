import { z } from "zod";
import { NETWORK } from "@/lib/testnet/constants";
import { normalizeSellerName } from "@/lib/testnet/seller-readiness";
import { createInvite, getBundle } from "@/lib/testnet/store";
import { actorRateLimit, errorJson, json, readJsonBody, networkGuard } from "../../_shared";
import { database, firstName, requireActor } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  role: z.enum(["spender", "seller"]),
  firstName: z.string(),
});

export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  try {
    const auth = await requireActor(request, ["payer"]);
    if ("response" in auth) return auth.response;
    const limited = actorRateLimit("invites", auth.actor.actorId, 20);
    if (limited) return limited;
    const body = bodySchema.parse(parsed.body);
    const databaseClient = database();
    const bundle = await getBundle(databaseClient, auth.actor.householdId);
    if (!bundle) throw new Error("household not found");
    if (body.role === "spender" && bundle.members.some((m) => m.role === "spender" && m.status !== "revoked")) {
      throw new Error("this family household already has a spender");
    }
    const name = firstName(body.firstName);
    if (
      body.role === "seller" &&
      bundle.sellers.some(
        (seller) =>
          seller.status !== "removed" &&
          normalizeSellerName(seller.displayName) === normalizeSellerName(name),
      )
    ) {
      throw new Error(
        "that seller is already invited or approved in this household; use the saved invite or switch to seller instead of creating a duplicate",
      );
    }
    const invite = await createInvite(databaseClient, {
      householdId: auth.actor.householdId,
      role: body.role,
      firstName: name,
    });
    return json({
      ok: true,
      network: NETWORK.name,
      inviteId: invite.inviteId,
      role: body.role,
      firstName: name,
      invitePath: `/household/invite#${invite.token}`,
      bundle: await getBundle(databaseClient, auth.actor.householdId, auth.actor),
    });
  } catch (error) {
    return errorJson(400, "invite_failed", error instanceof Error ? error.message : "failed");
  }
}
