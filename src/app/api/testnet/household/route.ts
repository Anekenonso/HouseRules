import { householdUsdcBalance, relayerKeypair, sponsorKeypair } from "@/lib/testnet/chain-server";
import { NETWORK, contracts } from "@/lib/testnet/constants";
import { payerDepositInstructions } from "@/lib/stellar/network";
import {
  dedupeSellers,
  sellerTrustlineReady,
} from "@/lib/testnet/seller-readiness";
import { getBundle } from "@/lib/testnet/store";
import { errorJson, json, networkGuard } from "../../_shared";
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
  const guard = networkGuard();
  if (guard) return guard;
  try {
    const auth = await requireActor(request);
    if ("response" in auth) return auth.response;
    const rawBundle = await getBundle(database(), auth.actor.householdId, auth.actor);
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
    // Unapproved-probe destination: testnet keeps the proven
    // trustline-ready sponsor account; mainnet uses the recipient-guard
    // contract so the sponsor only ever creates seller claim accounts.
    let probeDestination: string | null = null;
    try {
      probeDestination =
        NETWORK.name === "mainnet" ? contracts().recipientGuard : sponsorKeypair().publicKey();
    } catch { probeDestination = null; }
    const smartAccount = rawBundle.household.smartAccount;
    const householdBalanceStroops = smartAccount
      ? (await householdUsdcBalance(smartAccount))?.toString() ?? null
      : null;
    const sessions = await availableSessionEntries(request, auth.actor);
    return withSessionJar(
      json({
        ok: true,
        network: NETWORK.name,
        actor: auth.actor,
        sessions: publicSessionEntries(sessions),
        bundle,
        relayerPublicKey,
        probeDestination,
        householdBalanceStroops,
        deposit: smartAccount ? payerDepositInstructions(smartAccount) : null,
      }),
      sessions,
    );
  } catch (error) {
    return errorJson(500, "household_read_failed", error instanceof Error ? error.message : "failed");
  }
}
