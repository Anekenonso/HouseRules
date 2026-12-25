/**
 * POST /api/alerts — record an operational alert event.
 *
 * Body: { type, severity?, code (slug), txHash?, refusalCode?, message? }
 * Strict schema, no PII: messages are screened and never forwarded to
 * the optional ALERT_WEBHOOK_URL (https only), which receives codes +
 * public hash only. Webhook failure is recorded, never fatal.
 */
import { recordAlert, validateAlertInput } from "@/lib/proof/alerts";
import { NETWORK } from "@/lib/testnet/constants";
import { checkWriteAuth } from "@/lib/api-auth";
import { apiStores, clientBucket, errorJson, json, readJsonBody, networkGuard } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  const auth = checkWriteAuth(request);
  if (!auth.ok) return errorJson(auth.status, auth.code, auth.message);
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const validation = validateAlertInput(parsed.body);
  if (!validation.ok) {
    return errorJson(400, "invalid_alert", "alert failed validation", {
      issues: validation.issues,
    });
  }
  const { alertStore, rateLimiter } = apiStores();
  if (!rateLimiter.checkAndRecord(clientBucket(request, "alerts")).allowed) {
    return errorJson(429, "rate_limited", "too many alert submissions; retry later");
  }
  const event = await recordAlert(validation.input, {
    store: alertStore,
    webhookUrl: process.env.ALERT_WEBHOOK_URL,
  });
  return json({ ok: true, network: NETWORK.name, event }, 201);
}
