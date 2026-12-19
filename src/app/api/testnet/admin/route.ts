import { eq } from "drizzle-orm";
import { explorerTxUrl } from "@/lib/stellar/explorer";
import { NETWORK } from "@/lib/testnet/constants";
import { z } from "zod";
import { households, members, sellers } from "@/lib/db/schema";
import { submitAdminEnvelope } from "@/lib/testnet/chain-server";
import { getBundle } from "@/lib/testnet/store";
import { actorRateLimit, errorJson, json, readJsonBody, networkGuard } from "../../_shared";
import { database, requireActor } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  action: z.enum(["pause", "resume", "revoke", "add-seller", "remove-seller"]),
  sellerId: z.string().optional(),
  signedEnvelopeXdr: z.string().min(40).max(200_000),
});

/**
 * Payer-signed admin action. The relayer pays the testnet fee only;
 * the smart account itself enforces that only the payer owner signer
 * can pause, resume, revoke, or change approved sellers.
 */
export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  try {
    const auth = await requireActor(request, ["payer"]);
    if ("response" in auth) return auth.response;
    const limited = actorRateLimit("admin", auth.actor.actorId, 10);
    if (limited) return limited;
    const body = bodySchema.parse(parsed.body);
    const databaseClient = database();
    const bundle = await getBundle(databaseClient, auth.actor.householdId);
    if (!bundle?.household.smartAccount) throw new Error("household is not activated yet");

    const seller = body.sellerId
      ? bundle.sellers.find((candidate) => candidate.id === body.sellerId)
      : undefined;
    if ((body.action === "add-seller" || body.action === "remove-seller") && !seller?.claimAddress) {
      throw new Error("choose a seller who has finished setup");
    }

    const result = await submitAdminEnvelope({
      envelopeXdr: body.signedEnvelopeXdr,
      account: bundle.household.smartAccount,
    });

    const spender = bundle.members.find((member) => member.role === "spender");
    if (body.action === "pause") {
      await databaseClient
        .update(households)
        .set({ chainStatus: "paused", status: "paused" })
        .where(eq(households.id, bundle.household.id));
      if (spender) {
        await databaseClient
          .update(members)
          .set({ status: "paused", statusChangedAt: new Date() })
          .where(eq(members.id, spender.id));
      }
    } else if (body.action === "resume") {
      await databaseClient
        .update(households)
        .set({ chainStatus: "active", status: "active" })
        .where(eq(households.id, bundle.household.id));
      if (spender) {
        await databaseClient
          .update(members)
          .set({ status: "active", statusChangedAt: new Date() })
          .where(eq(members.id, spender.id));
      }
    } else if (body.action === "revoke") {
      await databaseClient
        .update(households)
        .set({ chainStatus: "revoked", status: "paused" })
        .where(eq(households.id, bundle.household.id));
      if (spender) {
        await databaseClient
          .update(members)
          .set({ status: "revoked", statusChangedAt: new Date() })
          .where(eq(members.id, spender.id));
      }
    } else if (body.action === "add-seller" && seller) {
      await databaseClient
        .update(sellers)
        .set({ status: "approved", removedAt: null })
        .where(eq(sellers.id, seller.id));
    } else if (body.action === "remove-seller" && seller) {
      await databaseClient
        .update(sellers)
        .set({ status: "removed", removedAt: new Date() })
        .where(eq(sellers.id, seller.id));
    }

    return json({
      ok: true,
      network: NETWORK.name,
      action: body.action,
      txHash: result.hash,
      ledger: result.ledger,
      explorerUrl: explorerTxUrl(result.hash, NETWORK.name),
      bundle: await getBundle(databaseClient, auth.actor.householdId, auth.actor),
    });
  } catch (error) {
    return errorJson(400, "admin_failed", error instanceof Error ? error.message : "admin action failed");
  }
}
