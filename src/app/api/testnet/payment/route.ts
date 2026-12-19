import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { paymentIntents, proofRows } from "@/lib/db/schema";
import { validateProofRow } from "@/lib/proof/archive";
import { relayPayment } from "@/lib/stellar/relayer";
import { NETWORK, contracts } from "@/lib/testnet/constants";
import { sponsorKeypair } from "@/lib/testnet/chain-server";
import { PROBE_REFUSAL_CODE, probeRequestError } from "@/lib/testnet/probes";
import {
  plainChainError,
  sellerTrustlineReady,
  TRUSTLINE_NEXT_STEP,
} from "@/lib/testnet/seller-readiness";
import { getBundle } from "@/lib/testnet/store";
import { alertSink, apiStores, clientBucket, errorJson, json, readJsonBody, networkGuard } from "../../_shared";
import { database, requireActor } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  sellerId: z.string().optional(),
  destination: z.string().optional(),
  amountStroops: z.string().regex(/^[1-9]\d*$/),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
  purpose: z.enum(["payment", "recorded_refusal"]).default("payment"),
  probe: z.enum(["unapproved", "over-cap"]).optional(),
  expectedRefusalCode: z.number().int().optional(),
  signedEnvelopeXdr: z.string().min(40).max(200_000),
});

/**
 * Spender-signed payment through the fee-only relayer. The server
 * re-checks household/seller/trustline/amount against the session,
 * archives a proof DB row for submitted outcomes, and never claims
 * naira landed. A seller without a USDC trustline is blocked before
 * simulation/submission with a plain next step (Contract #13).
 */
export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  try {
    const auth = await requireActor(request, ["spender"]);
    if ("response" in auth) return auth.response;
    const body = bodySchema.parse(parsed.body);
    const amount = BigInt(body.amountStroops);
    if (amount > NETWORK.caps.maxPaymentStroops) throw new Error("payment is at most 20 USDC");

    const databaseClient = database();
    const bundle = await getBundle(databaseClient, auth.actor.householdId);
    if (!bundle?.household.smartAccount) throw new Error("household is not activated yet");
    const seller = body.sellerId
      ? bundle.sellers.find((candidate) => candidate.id === body.sellerId)
      : undefined;
    if (body.sellerId && !seller) throw new Error("seller is not in this household");
    const destination = seller?.claimAddress ?? body.destination;
    if (!destination) throw new Error("seller receiving address is missing");
    if (body.purpose === "payment" && (!seller || seller.status !== "approved")) {
      throw new Error("approved seller required for a payment; use recorded refusal to probe rules");
    }
    // Refusal probes use fixed amounts. The unapproved probe pays the
    // controlled probe destination (testnet: sponsor account; mainnet:
    // recipient-guard contract, sponsor stays claim-creation only) and
    // bypasses the seller trustline gate, so it reaches the recipient
    // guard instead of dying on Contract #13.
    // Payments and the over-cap probe still need seller trustline first.
    if (body.purpose === "recorded_refusal") {
      if (!body.probe) throw new Error("choose the unapproved or over-cap check");
      let probeDestination: string | null = null;
      try {
        probeDestination =
          NETWORK.name === "mainnet" ? contracts().recipientGuard : sponsorKeypair().publicKey();
      } catch { probeDestination = null; }
      const probeError = probeRequestError({
        probe: body.probe,
        sellerId: body.sellerId,
        destination: body.destination,
        amountStroops: amount,
        capStroops: BigInt(bundle.household.capStroops ?? "0"),
        probeDestination,
        sellerApproved: seller?.status === "approved",
      });
      if (probeError) throw new Error(probeError);
      if (body.expectedRefusalCode !== PROBE_REFUSAL_CODE[body.probe]) {
        throw new Error("refusal check code does not match the chosen check");
      }
    }
    const trustlineGateApplies = !(body.purpose === "recorded_refusal" && body.probe === "unapproved");
    if (trustlineGateApplies && seller && (await sellerTrustlineReady(destination)) === false) {
      return errorJson(409, "seller_trustline_missing", TRUSTLINE_NEXT_STEP);
    }

    const amountKobo = Math.max(1, Math.round((Number(amount) * 15) / 1000));
    const sellerKey = seller?.id ?? destination;
    const existing = await databaseClient
      .select()
      .from(paymentIntents)
      .where(eq(paymentIntents.idempotencyKey, body.idempotencyKey))
      .limit(1);
    if (
      existing[0] &&
      (existing[0].householdId !== auth.actor.householdId ||
        existing[0].spenderId !== auth.actor.actorId ||
        existing[0].sellerId !== sellerKey ||
        existing[0].amountKobo !== amountKobo)
    ) {
      return errorJson(409, "idempotency_conflict", "idempotency key already used differently");
    }
    if (!existing[0]) {
      await databaseClient.insert(paymentIntents).values({
        idempotencyKey: body.idempotencyKey,
        householdId: auth.actor.householdId,
        spenderId: auth.actor.actorId,
        sellerId: sellerKey,
        amountKobo,
        note: body.purpose,
        status: "created",
      });
    }

    const stores = apiStores();
    const outcome = await relayPayment(
      {
        idempotencyKey: body.idempotencyKey,
        network: NETWORK.name,
        purpose: body.purpose,
        smartAccount: bundle.household.smartAccount,
        seller: destination,
        token: NETWORK.usdcSac,
        amountStroops: body.amountStroops,
        ...(body.expectedRefusalCode ? { expectedRefusalCode: body.expectedRefusalCode } : {}),
        signedEnvelopeXdr: body.signedEnvelopeXdr,
      },
      {
        config: stores.config,
        registry: stores.registry,
        budget: stores.budget,
        rateLimiter: stores.rateLimiter,
        onAlert: alertSink(stores),
      },
      clientBucket(request, "payment"),
    );

    if (!outcome.ok) {
      const message = plainChainError(outcome.message);
      await databaseClient
        .update(paymentIntents)
        .set({ status: "failed", refusalReason: message })
        .where(eq(paymentIntents.idempotencyKey, body.idempotencyKey));
      return errorJson(outcome.httpStatus, outcome.code, message, {
        ...(outcome.issues ? { issues: outcome.issues } : {}),
      });
    }

    const result = outcome.result;
    // Never silently drop a submitted outcome's proof row: archive it
    // (a recorded refusal with an undecoded reason archives with
    // refusalCode null), confirm by read-back, and surface
    // proofArchived/proofIssues so the receipt only claims "archived"
    // when it is true.
    let proof: unknown = null;
    let proofArchived = false;
    const proofIssues: string[] = [];
    if (result.status === "submitted" || result.status === "failed_on_chain") {
      const kind = result.status === "submitted" ? "payment" : "recorded_refusal";
      const validation = validateProofRow({
        id: `proof_${result.txHash.slice(0, 32)}`,
        kind,
        network: NETWORK.name,
        txHash: result.txHash,
        ...(result.ledger ? { ledger: result.ledger } : {}),
        smartAccount: bundle.household.smartAccount,
        seller: destination,
        token: NETWORK.usdcSac,
        amountStroops: body.amountStroops,
        amountKobo,
        refusalCode:
          kind === "recorded_refusal" ? (result.refusal?.code ?? null) : null,
        attestation:
          kind === "payment"
            ? `${NETWORK.name === "mainnet" ? "USDC" : "Test dollars"} paid to the seller; no naira bank credit claimed.`
            : result.refusal
              ? `Recorded ${NETWORK.name} refusal; balances unchanged apart from fee.`
              : `Recorded ${NETWORK.name} refusal; refusal reason not decoded from diagnostics; balances unchanged apart from fee.`,
      });
      if (!validation.ok) {
        proofIssues.push(...validation.issues);
      } else {
        try {
          await databaseClient
            .insert(proofRows)
            .values({
              id: validation.row.id,
              householdId: auth.actor.householdId,
              kind: validation.row.kind,
              network: NETWORK.name,
              simulated: false,
              txHash: validation.row.txHash,
              ledger: validation.row.ledger,
              smartAccount: validation.row.smartAccount,
              seller: validation.row.seller,
              token: validation.row.token,
              amountStroops: validation.row.amountStroops,
              amountKobo: validation.row.amountKobo,
              refusalCode: validation.row.refusalCode,
              sellerName: seller?.displayName ?? "",
              fundingSource: validation.row.fundingSource,
              seededAmountStroops: validation.row.seededAmountStroops,
              pairLabel: validation.row.pairLabel,
              repeatOfTxHash: validation.row.repeatOfTxHash,
              exitGrossKobo: validation.row.exitGrossKobo,
              exitFeeKobo: validation.row.exitFeeKobo,
              exitNetKobo: validation.row.exitNetKobo,
              exitApp: validation.row.exitApp,
              consentTier: "public_anonymous",
              attestation: validation.row.attestation,
              createdAt: new Date(validation.row.createdAt),
            })
            .onConflictDoNothing();
          const archived = await databaseClient
            .select({ id: proofRows.id })
            .from(proofRows)
            .where(
              and(
                eq(proofRows.txHash, result.txHash),
                eq(proofRows.kind, kind),
              ),
            )
            .limit(1);
          proofArchived = archived.length > 0;
          if (proofArchived) {
            proof = validation.row;
          } else {
            proofIssues.push("proof row insert did not land (no row on read-back)");
          }
        } catch {
          proofIssues.push("proof row archive insert failed; hash kept on the payment intent for backfill");
        }
      }
    } else {
      proofIssues.push(`proof row not archived for submission status ${result.status}`);
    }

    await databaseClient
      .update(paymentIntents)
      .set({
        status:
          result.status === "submitted"
            ? "confirmed"
            : result.status === "failed_on_chain"
              ? "refused"
              : "submitted",
        txHash: result.txHash,
        refusalReason: result.refusal ? `${result.refusal.title} (${result.refusal.code})` : null,
      })
      .where(eq(paymentIntents.idempotencyKey, body.idempotencyKey));

    return json(
      {
        ok: true,
        network: NETWORK.name,
        ...result,
        proof,
        proofArchived,
        proofIssues,
        bundle: await getBundle(databaseClient, auth.actor.householdId, auth.actor),
      },
      outcome.httpStatus,
    );
  } catch (error) {
    return errorJson(
      400,
      "payment_failed",
      plainChainError(error instanceof Error ? error.message : "payment failed"),
    );
  }
}
