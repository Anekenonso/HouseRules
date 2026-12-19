/**
 * POST /api/relayer — submit a pre-authorized payment envelope.
 *
 * Body: payment intent (see lib/stellar/payment.ts) including
 * idempotencyKey, network:"testnet", smartAccount, seller, token,
 * amountStroops, purpose, signedEnvelopeXdr (principal auth pre-signed).
 *
 * The relayer pays fees only; it cannot move principal or alter signed
 * auth. Duplicates return the prior result and never double-pay.
 * Submitted-failure refusals return 200 with their hash + decoded code.
 * When RELAYER_SECRET_KEY is unset/invalid: 503 labelled
 * relayer_not_configured / relayer_misconfigured, nothing submitted,
 * idempotency key not claimed. RELAYER_PAUSED=1 (or HOUSERULES_PAUSED=1)
 * is the incident kill switch: 503 relayer_paused, nothing submitted,
 * idempotency key not claimed (audit F-05, docs/MAINNET-SECURITY-OPS.md).
 */
import { relayerPaused, trustedClientBucket } from "@/lib/ops/guards";
import { recordAlert } from "@/lib/proof/alerts";
import { NETWORK } from "@/lib/testnet/constants";
import { relayPayment } from "@/lib/stellar/relayer";
import { apiStores, errorJson, json, readJsonBody, networkGuard } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const guard = networkGuard();
  if (guard) return guard;
  const { config, budget, storeMode, databaseEnv } = apiStores();
  return json({
    ok: true,
    network: NETWORK.name,
    configured: config.configured,
    paused: relayerPaused(),
    storeMode,
    databaseEnv,
    status: config.reason,
    relayerPublicKey: config.relayerPublicKey,
    label: config.configured
      ? "Relayer pays testnet fees only; principal auth must arrive pre-signed."
      : "Relayer not configured on this deployment; submissions return 503 and nothing is sent.",
    demoBudget: budget.snapshot(),
  });
}

export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  if (relayerPaused()) {
    return errorJson(
      503,
      "relayer_paused",
      "relayer is paused by the operator; nothing was submitted and the idempotency key was not claimed",
    );
  }
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const stores = apiStores();
  const outcome = await relayPayment(
    parsed.body,
    {
      config: stores.config,
      registry: stores.registry,
      budget: stores.budget,
      rateLimiter: stores.rateLimiter,
      onAlert: (event) => {
        void recordAlert(
          {
            type: event.type,
            severity: event.severity,
            code: event.code,
            txHash: event.txHash,
            refusalCode: event.refusalCode,
          },
          {
            store: stores.alertStore,
            webhookUrl: process.env.ALERT_WEBHOOK_URL,
          },
        ).catch(() => undefined);
      },
    },
    trustedClientBucket(request, "relayer"),
  );
  if (!outcome.ok) {
    return errorJson(outcome.httpStatus, outcome.code, outcome.message, {
      ...(outcome.issues ? { issues: outcome.issues } : {}),
      ...(outcome.retryAfterMs
        ? { retryAfterMs: outcome.retryAfterMs }
        : {}),
    });
  }
  return json(
    {
      ok: true,
      network: NETWORK.name,
      ...outcome.result,
      feePayer: outcome.summary.feePayer,
      feeStroops: outcome.summary.feeStroops,
      kind: outcome.summary.kind,
    },
    outcome.httpStatus,
  );
}
