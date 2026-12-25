import { z } from "zod";
import { NETWORK } from "@/lib/testnet/constants";
import { findSessionJarEntry } from "@/lib/testnet/session-jar";
import { getBundle, getSession } from "@/lib/testnet/store";
import { errorJson, json, readJsonBody, networkGuard } from "../../../_shared";
import {
  availableSessionEntries,
  database,
  publicSessionEntries,
  requireActor,
  sessionJar,
  withSession,
} from "../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  actorId: z.string().min(1),
  role: z.enum(["payer", "spender", "seller"]),
});

/**
 * Switch active role using a session token this browser already received.
 * This never mints a session for another actor; lost cookies must use the
 * signer-proof recovery route.
 */
export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  try {
    const auth = await requireActor(request);
    if ("response" in auth) return auth.response;
    const body = bodySchema.parse(parsed.body);
    const target = {
      householdId: auth.actor.householdId,
      actorId: body.actorId,
      role: body.role,
    };
    const entry = findSessionJarEntry(sessionJar(request), target);
    if (!entry) {
      return errorJson(
        404,
        "session_not_on_this_phone",
        "that role session is not saved on this phone; recover it with its enrolled signer",
      );
    }
    const actor = await getSession(database(), entry.token);
    if (
      !actor ||
      actor.householdId !== target.householdId ||
      actor.actorId !== target.actorId ||
      actor.role !== target.role
    ) {
      return errorJson(401, "session_expired", "that saved role session has expired; recover it with its enrolled signer");
    }
    const sessions = await availableSessionEntries(request, actor);
    return withSession(
      json({
        ok: true,
        network: NETWORK.name,
        actor,
        sessions: publicSessionEntries(sessions),
        bundle: await getBundle(database(), actor.householdId, actor),
      }),
      entry,
      request,
    );
  } catch (error) {
    return errorJson(400, "session_switch_failed", error instanceof Error ? error.message : "failed");
  }
}
