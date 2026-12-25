import { StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";
import { NETWORK } from "@/lib/testnet/constants";
import { prepareSellerClaimSandwich } from "@/lib/testnet/chain-server";
import { getInvite } from "@/lib/testnet/store";
import { errorJson, json, readJsonBody, networkGuard } from "../../../_shared";
import { database } from "../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  token: z.string().min(20),
  claimAddress: z.string(),
});

/**
 * Prepare the sponsored seller claim sandwich (seller holds 0 XLM)
 * for the seller phone to sign with its PIN key. The envelope is
 * pinned to the exact 4-op shape and re-validated on submit; this
 * endpoint moves no money and needs a valid seller invite.
 */
export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  try {
    const body = bodySchema.parse(parsed.body);
    if (!StrKey.isValidEd25519PublicKey(body.claimAddress)) {
      throw new Error("seller receiving address is invalid");
    }
    const invite = await getInvite(database(), body.token);
    if (!invite || invite.role !== "seller") {
      return errorJson(404, "invite_invalid", "invite is invalid, expired, or already used");
    }
    const prepared = await prepareSellerClaimSandwich(body.claimAddress);
    return json({
      ok: true,
      network: NETWORK.name,
      envelopeXdr: prepared?.envelopeXdr ?? null,
      alreadyExists: prepared === null,
    });
  } catch (error) {
    return errorJson(
      400,
      "claim_prepare_failed",
      error instanceof Error ? error.message : "failed",
    );
  }
}
