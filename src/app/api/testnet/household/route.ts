import { relayerKeypair, sponsorKeypair } from "@/lib/testnet/chain-server";
import {
  dedupeSellers,
  sellerTrustlineReady,
} from "@/lib/testnet/seller-readiness";
import { getBundle } from "@/lib/testnet/store";
import { errorJson, json, testnetGuard } from "../../_shared";
import {
  availableSessionEntries,
  database,
  publicSessionEntries,
  requireActor,
  withSessionJar,
} from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = testnetGuard();
  if (guard) return guard;
  try {
    const auth = await requireActor(request);
    if ("response" in auth) return auth.response;
    const rawBundle = await getBundle(database(), auth.actor.householdId);
    if (!rawBundle) return errorJson(404, "household_not_found", "household not found");
    const sellers = await Promise.all(
      dedupeSellers(rawBundle.sellers).map(async (seller) => ({
        ...seller,
        trustlineReady: await sellerTrustlineReady(seller.claimAddress),
      })),
    );
    const bundle = { ...rawBundle, sellers };
    let relayerPublicKey: string | null = null;
    try {
      relayerPublicKey = relayerKeypair().publicKey();
    } catch {
      relayerPublicKey = null;
    }
    // Controlled, trustline-ready destination for the unapproved probe:
    // sponsor trustline is ensured during activation funding.
    let probeDestination: string | null = null;
    try { probeDestination = sponsorKeypair().publicKey(); } catch { probeDestination = null; }
    const sessions = await availableSessionEntries(request, auth.actor);
    return withSessionJar(
      json({
        ok: true,
        network: "testnet",
        actor: auth.actor,
        sessions: publicSessionEntries(sessions),
        bundle,
        relayerPublicKey,
        probeDestination,
      }),
      sessions,
    );
  } catch (error) {
    return errorJson(500, "household_read_failed", error instanceof Error ? error.message : "failed");
  }
}
