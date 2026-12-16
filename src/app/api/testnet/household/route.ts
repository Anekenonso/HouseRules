import { relayerKeypair } from "@/lib/testnet/chain-server";
import { getBundle } from "@/lib/testnet/store";
import { errorJson, json, testnetGuard } from "../../_shared";
import { database, requireActor } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = testnetGuard();
  if (guard) return guard;
  try {
    const auth = await requireActor(request);
    if ("response" in auth) return auth.response;
    const bundle = await getBundle(database(), auth.actor.householdId);
    if (!bundle) return errorJson(404, "household_not_found", "household not found");
    let relayerPublicKey: string | null = null;
    try {
      relayerPublicKey = relayerKeypair().publicKey();
    } catch {
      relayerPublicKey = null;
    }
    return json({ ok: true, network: "testnet", actor: auth.actor, bundle, relayerPublicKey });
  } catch (error) {
    return errorJson(500, "household_read_failed", error instanceof Error ? error.message : "failed");
  }
}
