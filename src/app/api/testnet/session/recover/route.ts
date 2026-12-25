import { z } from "zod";
import { NETWORK } from "@/lib/testnet/constants";
import {
  decodeRecoveryChallenge,
  verifyRecoveryProof,
} from "@/lib/testnet/session-recovery";
import { getSessionTarget } from "@/lib/testnet/session-target";
import { createSession, getBundle } from "@/lib/testnet/store";
import { errorJson, json, readJsonBody, networkGuard } from "../../../_shared";
import {
  availableSessionEntries,
  cookieValue,
  database,
  publicSessionEntries,
  RECOVERY_CHALLENGE_COOKIE,
  requireActor,
  resolveSessionEntry,
  withSession,
} from "../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const proofSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pin-ed25519"), signature: z.string().min(1) }),
  z.object({
    kind: z.literal("passkey"),
    credentialId: z.string().min(1),
    authenticatorData: z.string().min(1),
    clientDataJSON: z.string().min(1),
    signature: z.string().min(1),
  }),
]);

const bodySchema = z.object({
  actorId: z.string().min(1),
  role: z.enum(["payer", "spender", "seller"]),
  proof: proofSchema,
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
    const challenge = decodeRecoveryChallenge(cookieValue(request, RECOVERY_CHALLENGE_COOKIE));
    if (
      !challenge ||
      challenge.householdId !== auth.actor.householdId ||
      challenge.actorId !== body.actorId ||
      challenge.role !== body.role
    ) {
      return errorJson(400, "recovery_challenge_missing", "start role recovery again; the challenge expired or changed");
    }
    const databaseClient = database();
    const target = await getSessionTarget(databaseClient, {
      householdId: auth.actor.householdId,
      actorId: body.actorId,
      role: body.role,
    });
    if (!target?.signer) {
      return errorJson(404, "recovery_target_not_enrolled", "that role is not enrolled in this household");
    }
    const origin = request.headers.get("origin") ?? new URL(request.url).origin;
    const verified = verifyRecoveryProof({
      challenge,
      signer: target.signer,
      proof: body.proof,
      origin,
    });
    if (!verified) {
      return errorJson(403, "recovery_proof_failed", "that signer did not prove this role on this phone");
    }
    const preserved = await resolveSessionEntry(request).catch(() => null);
    const actor = {
      householdId: target.householdId,
      actorId: target.actorId,
      role: target.role,
    };
    const token = await createSession(databaseClient, actor);
    const entry = { ...actor, token };
    const sessions = await availableSessionEntries(request, actor).catch(() => []);
    const response = withSession(
      json({
        ok: true,
        network: NETWORK.name,
        actor,
        sessions: publicSessionEntries([...sessions, entry]),
        bundle: await getBundle(databaseClient, actor.householdId, actor),
      }),
      entry,
      request,
      preserved,
    );
    response.cookies.set(RECOVERY_CHALLENGE_COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return response;
  } catch (error) {
    return errorJson(400, "session_recovery_failed", error instanceof Error ? error.message : "failed");
  }
}
