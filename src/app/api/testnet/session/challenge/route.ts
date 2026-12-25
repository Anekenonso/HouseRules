import { z } from "zod";
import { NETWORK } from "@/lib/testnet/constants";
import {
  encodeRecoveryChallenge,
  newRecoveryChallenge,
  recoveryDigest,
  RECOVERY_CHALLENGE_TTL_MS,
} from "@/lib/testnet/session-recovery";
import { getSessionTarget } from "@/lib/testnet/session-target";
import { errorJson, json, readJsonBody, networkGuard } from "../../../_shared";
import { database, RECOVERY_CHALLENGE_COOKIE, requireActor } from "../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  actorId: z.string().min(1),
  role: z.enum(["payer", "spender", "seller"]),
});

export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  try {
    const auth = await requireActor(request);
    if ("response" in auth) return auth.response;
    const body = bodySchema.parse(parsed.body);
    const target = await getSessionTarget(database(), {
      householdId: auth.actor.householdId,
      actorId: body.actorId,
      role: body.role,
    });
    if (!target?.signer) {
      return errorJson(404, "recovery_target_not_enrolled", "that role is not enrolled in this household");
    }
    const challenge = newRecoveryChallenge({
      householdId: target.householdId,
      actorId: target.actorId,
      role: target.role,
    });
    const response = json({
      ok: true,
      network: NETWORK.name,
      actor: { householdId: target.householdId, actorId: target.actorId, role: target.role },
      signerKind: target.signer.kind,
      digest: recoveryDigest(challenge).toString("base64url"),
      expiresAt: challenge.expiresAt,
    });
    response.cookies.set(RECOVERY_CHALLENGE_COOKIE, encodeRecoveryChallenge(challenge), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: Math.ceil(RECOVERY_CHALLENGE_TTL_MS / 1000),
    });
    return response;
  } catch (error) {
    return errorJson(400, "recovery_challenge_failed", error instanceof Error ? error.message : "failed");
  }
}
