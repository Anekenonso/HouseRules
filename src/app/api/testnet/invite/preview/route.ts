import { z } from "zod";
import { NETWORK } from "@/lib/testnet/constants";
import { getBundle, getInvite } from "@/lib/testnet/store";
import { errorJson, json, readJsonBody, networkGuard } from "../../../_shared";
import { database } from "../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  try {
    const { token } = z.object({ token: z.string().min(20) }).parse(parsed.body);
    const databaseClient = database();
    const invite = await getInvite(databaseClient, token);
    if (!invite) return errorJson(404, "invite_invalid", "invite is invalid, expired, or already used");
    const bundle = await getBundle(databaseClient, invite.householdId, null);
    if (!bundle) return errorJson(404, "household_not_found", "household not found");
    const payer = bundle.members.find((member) => member.role === "payer");
    const invited =
      invite.role === "spender"
        ? bundle.members.find((member) => member.id === invite.memberId)
        : bundle.sellers.find((seller) => seller.id === invite.sellerId);
    return json({
      ok: true,
      network: NETWORK.name,
      role: invite.role,
      invitedName: invited && "firstName" in invited ? invited.firstName : invited?.displayName,
      payerName: payer?.firstName,
      capStroops: bundle.household.capStroops,
      chainStatus: bundle.household.chainStatus,
    });
  } catch (error) {
    return errorJson(400, "invite_preview_failed", error instanceof Error ? error.message : "failed");
  }
}
