import { eq } from "drizzle-orm";
import { households } from "@/lib/db/schema";
import { deployHouseholdAccount, householdUsdcBalance } from "@/lib/testnet/chain-server";
import { NETWORK } from "@/lib/testnet/constants";
import { assertActivationWithinDailyCap, pilotRequired } from "@/lib/security/pilot";
import { payerDepositInstructions } from "@/lib/stellar/network";
import {
  dedupeSellers,
  sellerTrustlineReady,
  TRUSTLINE_NEXT_STEP,
} from "@/lib/testnet/seller-readiness";
import { getBundle } from "@/lib/testnet/store";
import { actorRateLimit, errorJson, json, networkGuard } from "../../_shared";
import { database, requireActor, signerFromRow } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Deploy the ruled smart account once payer, spender, and at least one
 * trustline-ready seller have enrolled. Funding is payer-funded only:
 * the response carries deposit instructions for the payer's own USDC;
 * the sponsor never funds households. Mainnet activation requires a
 * pilot-approved household (F-02) inside the per-day cap.
 */
export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  try {
    const auth = await requireActor(request, ["payer"]);
    if ("response" in auth) return auth.response;
    const limited = actorRateLimit("activate", auth.actor.actorId, 5);
    if (limited) return limited;
    const databaseClient = database();
    const bundle = await getBundle(databaseClient, auth.actor.householdId);
    if (!bundle) return errorJson(404, "household_not_found", "household not found");
    if (bundle.household.network !== NETWORK.name) {
      return errorJson(409, "network_mismatch", `this household belongs to ${bundle.household.network}; this deployment serves ${NETWORK.name}`);
    }
    if (bundle.household.smartAccount) {
      const balance = await householdUsdcBalance(bundle.household.smartAccount);
      return json({
        ok: true,
        network: NETWORK.name,
        bundle: await getBundle(databaseClient, auth.actor.householdId, auth.actor),
        alreadyActive: true,
        householdBalanceStroops: balance?.toString() ?? null,
        deposit: payerDepositInstructions(bundle.household.smartAccount),
      });
    }
    if (pilotRequired() && !bundle.household.pilotApproved) {
      return errorJson(403, "pilot_not_approved", "this household is not pilot-approved; activation needs Austin's approval");
    }
    await assertActivationWithinDailyCap(databaseClient);
    const payer = bundle.members.find((member) => member.role === "payer");
    const spender = bundle.members.find(
      (member) => member.role === "spender" && member.status === "active",
    );
    const approved = dedupeSellers(bundle.sellers).filter(
      (seller) => seller.status === "approved" && seller.claimAddress,
    );
    const sellers = [];
    for (const seller of approved) {
      if ((await sellerTrustlineReady(seller.claimAddress)) === true) sellers.push(seller);
    }
    if (!payer) throw new Error("payer is missing");
    if (!spender) throw new Error("spender must accept the invite before activation");
    if (approved.length === 0) {
      throw new Error("at least one seller must accept the invite before activation");
    }
    if (sellers.length === 0) throw new Error(TRUSTLINE_NEXT_STEP);
    if (!bundle.household.capStroops) throw new Error("daily cap is missing");

    const deployed = await deployHouseholdAccount({
          householdId: bundle.household.id,
          payer: signerFromRow(payer),
          spender: signerFromRow(spender),
          capStroops: BigInt(bundle.household.capStroops),
          sellerAddresses: sellers.map((seller) => seller.claimAddress as string),
        });

    await databaseClient
      .update(households)
      .set({
        smartAccount: deployed.account,
        token: NETWORK.usdcSac,
        spenderRuleId: NETWORK.spenderRuleId,
        deployTxHash: deployed.deployTxHash,
        chainStatus: "active",
        status: "active",
        capKobo: Math.max(1, Math.round((Number(bundle.household.capStroops) * 15) / 1000)),
        // No sponsor float: zero until the payer deposits their own USDC.
        balanceKobo: 0,
        rulesUpdatedAt: new Date(),
        rulesExpiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
      })
      .where(eq(households.id, bundle.household.id));

    const balance = await householdUsdcBalance(deployed.account);
    return json({
      ok: true,
      network: NETWORK.name,
      smartAccount: deployed.account,
      deployTxHash: deployed.deployTxHash,
      householdBalanceStroops: balance?.toString() ?? null,
      deposit: payerDepositInstructions(deployed.account),
      bundle: await getBundle(databaseClient, auth.actor.householdId, auth.actor),
    });
  } catch (error) {
    return errorJson(
      400,
      "activate_failed",
      error instanceof Error ? error.message : "activation failed",
    );
  }
}
