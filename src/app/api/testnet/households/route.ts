import { z } from "zod";
import { NETWORK } from "@/lib/testnet/constants";
import { createHousehold, createSession, getBundle } from "@/lib/testnet/store";
import { pilotCodeValid, pilotRequired } from "@/lib/security/pilot";
import { actorRateLimit, clientBucket, errorJson, json, readJsonBody, networkGuard } from "../../_shared";
import { database, firstName, resolveSessionEntry, withSession } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  firstName: z.string(),
  capStroops: z.string().regex(/^[1-9]\d*$/),
  pilotCode: z.string().min(8).max(128).optional(),
  signer: z.object({
    kind: z.enum(["passkey", "pin-ed25519"]),
    publicKey: z.string(),
    credentialId: z.string().optional(),
  }),
});

export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  try {
    const limited = actorRateLimit("household-create", clientBucket(request, "ip"), 5);
    if (limited) return limited;
    const body = bodySchema.parse(parsed.body);
    const cap = BigInt(body.capStroops);
    if (cap > NETWORK.caps.maxPaymentStroops) {
      throw new Error("daily cap is at most 20 USDC; tester households should use 2-5 USDC/day");
    }
    const pilotApproved = pilotCodeValid(body.pilotCode);
    if (pilotRequired() && !pilotApproved) {
      return errorJson(403, "pilot_invite_required", "HouseRules is invite-only for the pilot; ask for a pilot code");
    }
    const databaseClient = database();
    const { householdId, payerId } = await createHousehold(databaseClient, {
      firstName: firstName(body.firstName),
      capStroops: body.capStroops,
      signer: body.signer,
      pilotApproved,
    });
    const preserved = await resolveSessionEntry(request).catch(() => null);
    const actor = { householdId, actorId: payerId, role: "payer" as const };
    const token = await createSession(databaseClient, actor);
    return withSession(
      json({ ok: true, network: NETWORK.name, actor, bundle: await getBundle(databaseClient, householdId, actor),
        capGuidance: "Tester households: set the daily cap to 2-5 USDC." }),
      { ...actor, token },
      request,
      preserved,
    );
  } catch (error) {
    return errorJson(400, "create_household_failed", error instanceof Error ? error.message : "failed");
  }
}
