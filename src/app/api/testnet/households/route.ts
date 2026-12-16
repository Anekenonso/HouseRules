import { z } from "zod";
import { createHousehold, createSession, getBundle } from "@/lib/testnet/store";
import { errorJson, json, readJsonBody, testnetGuard } from "../../_shared";
import { database, firstName, resolveSessionEntry, withSession } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  firstName: z.string(),
  capStroops: z.string().regex(/^[1-9]\d*$/),
  signer: z.object({
    kind: z.enum(["passkey", "pin-ed25519"]),
    publicKey: z.string(),
    credentialId: z.string().optional(),
  }),
});

export async function POST(request: Request) {
  const guard = testnetGuard();
  if (guard) return guard;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  try {
    const body = bodySchema.parse(parsed.body);
    const cap = BigInt(body.capStroops);
    if (cap > 100_000_000n) throw new Error("testnet cap is at most 10 USDC");
    const databaseClient = database();
    const { householdId, payerId } = await createHousehold(databaseClient, {
      firstName: firstName(body.firstName),
      capStroops: body.capStroops,
      signer: body.signer,
    });
    const preserved = await resolveSessionEntry(request).catch(() => null);
    const actor = { householdId, actorId: payerId, role: "payer" as const };
    const token = await createSession(databaseClient, actor);
    return withSession(
      json({ ok: true, network: "testnet", actor, bundle: await getBundle(databaseClient, householdId) }),
      { ...actor, token },
      request,
      preserved,
    );
  } catch (error) {
    return errorJson(400, "create_household_failed", error instanceof Error ? error.message : "failed");
  }
}
