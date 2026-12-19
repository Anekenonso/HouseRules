import { z } from "zod";
import { explorerTxUrl } from "@/lib/stellar/explorer";
import { NETWORK } from "@/lib/testnet/constants";
import { submitSellerTrustline } from "@/lib/testnet/chain-server";
import { getBundle } from "@/lib/testnet/store";
import { actorRateLimit, errorJson, json, readJsonBody, networkGuard } from "../../../_shared";
import { database, requireActor } from "../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  signedEnvelopeXdr: z.string().min(40).max(200_000),
});

/**
 * Seller-signed USDC trustline for the claim account. The seller PIN
 * key signs on her phone; the server only submits the exact envelope.
 */
export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  try {
    const auth = await requireActor(request, ["seller"]);
    if ("response" in auth) return auth.response;
    const limited = actorRateLimit("trustline", auth.actor.actorId, 10);
    if (limited) return limited;
    const body = bodySchema.parse(parsed.body);
    const databaseClient = database();
    const bundle = await getBundle(databaseClient, auth.actor.householdId);
    const seller = bundle?.sellers.find((candidate) => candidate.id === auth.actor.actorId);
    if (!seller?.claimAddress) throw new Error("seller claim account is not enrolled yet");

    const result = await submitSellerTrustline(body.signedEnvelopeXdr, seller.claimAddress);
    return json({
      ok: true,
      network: NETWORK.name,
      txHash: result.hash,
      ledger: result.ledger,
      explorerUrl: explorerTxUrl(result.hash, NETWORK.name),
      claimAddress: seller.claimAddress,
      bundle: await getBundle(databaseClient, auth.actor.householdId, auth.actor),
    });
  } catch (error) {
    return errorJson(
      400,
      "trustline_failed",
      error instanceof Error ? error.message : "trustline failed",
    );
  }
}
