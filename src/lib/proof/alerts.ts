/**
 * Operational alerts: record an event, optionally POST it to a webhook.
 *
 * No PII ever leaves (or is stored): strict schema, slug codes only,
 * free-text messages screened for email/phone/secret patterns, and the
 * webhook payload excludes the free-text message entirely — it carries
 * type/severity/code/hash/refusal code, all already public or internal
 * operational data. Webhook failure never fails the caller; it is
 * recorded on the event.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { normalizeTxHash } from "@/lib/stellar/explorer";
import { activeNetwork, type StellarNetworkName } from "@/lib/stellar/network";
import { isKnownRefusalCode } from "@/lib/stellar/refusal";
import { findPii } from "./archive";

export const ALERT_TYPES = [
  "relayer_failure",
  "refusal",
  "budget",
  "proof",
  "system",
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];
export type AlertSeverity = "info" | "warn" | "critical";

export const alertInputSchema = z.strictObject({
  type: z.enum(ALERT_TYPES),
  severity: z.enum(["info", "warn", "critical"]).default("info"),
  /** Machine slug, e.g. submission_unknown, refusal_4108. */
  code: z.string().regex(/^[a-z0-9_]{3,64}$/, "code must be a lowercase slug"),
  txHash: z
    .string()
    .refine((v) => normalizeTxHash(v) !== null, "txHash must be 64 hex characters")
    .optional(),
  refusalCode: z
    .number()
    .int()
    .refine(isKnownRefusalCode, "refusalCode must be a known code (4108/3221/3016/3000)")
    .optional(),
  message: z
    .string()
    .max(200)
    .refine((v) => findPii(v) === null, "message must not contain PII or secrets")
    .optional(),
});

export type AlertInput = z.infer<typeof alertInputSchema>;

export interface AlertEvent {
  id: string;
  at: string;
  network: StellarNetworkName;
  type: AlertType;
  severity: AlertSeverity;
  code: string;
  txHash: string | null;
  refusalCode: number | null;
  message: string | null;
  webhook: { attempted: boolean; ok: boolean | null; status: number | null };
}

export type AlertValidation =
  | { ok: true; input: AlertInput }
  | { ok: false; issues: string[] };

export function validateAlertInput(input: unknown): AlertValidation {
  const parsed = alertInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map(
        (i) => `${i.path.join(".") || "body"}: ${i.message}`,
      ),
    };
  }
  return { ok: true, input: parsed.data };
}

export interface AlertStore {
  add(event: AlertEvent): Promise<AlertEvent>;
  list(limit?: number): Promise<AlertEvent[]>;
}

export class InMemoryAlertStore implements AlertStore {
  private events: AlertEvent[] = [];
  constructor(private maxEvents = 200) {}
  async add(event: AlertEvent): Promise<AlertEvent> {
    this.events.unshift(event);
    if (this.events.length > this.maxEvents) {
      this.events.length = this.maxEvents;
    }
    return event;
  }
  async list(limit = 50): Promise<AlertEvent[]> {
    return this.events.slice(0, Math.min(Math.max(limit, 1), this.maxEvents));
  }
}

/** Webhook must be https (http only for localhost dev). */
export function isAllowedWebhookUrl(raw: string | undefined): raw is string {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return (
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        (url.hostname === "localhost" || url.hostname === "127.0.0.1"))
    );
  } catch {
    return false;
  }
}

export interface RecordAlertDeps {
  store: AlertStore;
  webhookUrl?: string;
  fetchFn?: typeof fetch;
  now?: Date;
}

export async function recordAlert(
  input: AlertInput,
  deps: RecordAlertDeps,
): Promise<AlertEvent> {
  const event: AlertEvent = {
    id: randomUUID(),
    at: (deps.now ?? new Date()).toISOString(),
    network: activeNetwork().name,
    type: input.type,
    severity: input.severity,
    code: input.code,
    txHash: input.txHash ? normalizeTxHash(input.txHash) : null,
    refusalCode: input.refusalCode ?? null,
    message: input.message ?? null,
    webhook: { attempted: false, ok: null, status: null },
  };
  if (isAllowedWebhookUrl(deps.webhookUrl)) {
    event.webhook.attempted = true;
    try {
      const fetchFn = deps.fetchFn ?? fetch;
      const response = await fetchFn(deps.webhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        // No free-text message, no PII: operational codes + public hash.
        body: JSON.stringify({
          id: event.id,
          at: event.at,
          network: event.network,
          type: event.type,
          severity: event.severity,
          code: event.code,
          txHash: event.txHash,
          refusalCode: event.refusalCode,
        }),
        signal: AbortSignal.timeout(5_000),
      });
      event.webhook.ok = response.ok;
      event.webhook.status = response.status;
    } catch {
      event.webhook.ok = false;
      event.webhook.status = null;
    }
  }
  return deps.store.add(event);
}
