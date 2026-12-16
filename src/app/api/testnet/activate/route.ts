import { eq } from "drizzle-orm";
import { households } from "@/lib/db/schema";
import { deployHouseholdAccount, fundHouseholdAccount } from "@/lib/testnet/chain-server";
import { TESTNET } from "@/lib/testnet/constants";
import {
  dedupeSellers,
  sellerTrustlineReady,
  TRUSTLINE_NEXT_STEP,
} from "@/lib/testnet/seller-readiness";
import { getBundle } from "@/lib/testnet/store";
import { errorJson, json, testnetGuard } from "../../_shared";
import { database, requireActor, signerFromRow } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Deploy + fund the ruled smart account once payer, spender, and at
 * least one trustline-ready seller have enrolled. Testnet USDC only.
 */
export async function POST(request: Request) {
  const guard = testnetGuard();
  if (guard) return guard;
  try {
    const auth = await requireActor(request, ["payer"]);
    if ("response" in auth) return auth.response;
    const databaseClient = database();
    const bundle = await getBundle(databaseClient, auth.actor.householdId);
    if (!bundle) return errorJson(404, "household_not_found", "household not found");
    if (bundle.household.smartAccount && bundle.household.fundTxHash) {
      return json({ ok: true, network: "testnet", bundle, alreadyActive: true });
    }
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

    const deployed = bundle.household.smartAccount
      ? { account: bundle.household.smartAccount, deployTxHash: bundle.household.deployTxHash }
      : await deployHouseholdAccount({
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
        token: TESTNET.usdcSac,
        spenderRuleId: TESTNET.spenderRuleId,
        deployTxHash: deployed.deployTxHash,
        chainStatus: "active",
        status: "active",
        capKobo: Math.max(1, Math.round((Number(bundle.household.capStroops) * 15) / 1000)),
        balanceKobo: 150_000,
        rulesUpdatedAt: new Date(),
        rulesExpiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
      })
      .where(eq(households.id, bundle.household.id));

    const fundTxHash = bundle.household.fundTxHash ?? (await fundHouseholdAccount(deployed.account));
    await databaseClient
      .update(households)
      .set({ fundTxHash })
      .where(eq(households.id, bundle.household.id));

    return json({
      ok: true,
      network: "testnet",
      smartAccount: deployed.account,
      deployTxHash: deployed.deployTxHash,
      fundTxHash,
      bundle: await getBundle(databaseClient, auth.actor.householdId),
    });
  } catch (error) {
    return errorJson(
      400,
      "activate_failed",
      error instanceof Error ? error.message : "activation failed",
    );
  }
}
