/**
 * Records and alerts: every household state change and payment outcome
 * leaves an append-only record. Alerts are the subset a person must see
 * promptly (the payer above all: refusals, pauses, revocations, sweeps).
 *
 * Records carry first name / role only — no secrets, no account numbers,
 * no phone numbers. A record is not proof: only a submitted transaction
 * hash proves anything on-chain (see proof.ts).
 */

import { sha256Hex } from "./hash";
import {
  CoreError,
  assertId,
  assertKobo,
  parseTimeMs,
  type EventId,
  type HouseholdId,
  type MemberId,
} from "./types";

export type HouseholdEventType =
  | "household_created"
  | "household_funded"
  | "household_paused"
  | "household_resumed"
  | "household_swept"
  | "spender_invited"
  | "spender_joined"
  | "spender_paused"
  | "spender_reinstated"
  | "spender_revoked"
  | "rules_set"
  | "seller_added"
  | "seller_removed"
  | "payment_submitted"
  | "payment_confirmed"
  | "payment_refused"
  | "seller_claim_credited"
  | "seller_exit_completed"
  | "subscription_charged";

export type AlertSeverity = "info" | "attention" | "urgent";
export type EventAudience = "payer" | "spender" | "seller" | "household";

export interface HouseholdEvent {
  id: EventId;
  householdId: HouseholdId;
  type: HouseholdEventType;
  /** Who acted (member id), or null for system-derived records. */
  actorId: MemberId | null;
  /** Who/what it is about (member or seller id), when applicable. */
  subjectId: string | null;
  amountKobo: number | null;
  /** Plain-language line, safe to show the audience. */
  message: string;
  severity: AlertSeverity;
  audience: EventAudience;
  createdAt: string;
  metadata: Record<string, string | number | boolean | null>;
}

export interface Alert {
  id: string;
  eventId: EventId;
  householdId: HouseholdId;
  type: HouseholdEventType;
  severity: AlertSeverity;
  audience: EventAudience;
  message: string;
  amountKobo: number | null;
  createdAt: string;
  readAt: string | null;
}

/**
 * Which records become alerts, for whom, and how loudly. Anything absent
 * here is record-only. Refusals and revocations always reach the payer —
 * "no cash, no accusation" only works if the payer sees them promptly.
 */
export const EVENT_ALERT_POLICY: Partial<
  Record<HouseholdEventType, { severity: AlertSeverity; audience: EventAudience }>
> = {
  household_funded: { severity: "info", audience: "household" },
  household_paused: { severity: "attention", audience: "household" },
  household_resumed: { severity: "info", audience: "household" },
  household_swept: { severity: "attention", audience: "household" },
  spender_joined: { severity: "info", audience: "payer" },
  spender_paused: { severity: "attention", audience: "spender" },
  spender_reinstated: { severity: "info", audience: "spender" },
  spender_revoked: { severity: "urgent", audience: "household" },
  rules_set: { severity: "info", audience: "household" },
  seller_added: { severity: "info", audience: "household" },
  seller_removed: { severity: "attention", audience: "household" },
  payment_confirmed: { severity: "info", audience: "payer" },
  payment_refused: { severity: "attention", audience: "payer" },
  seller_claim_credited: { severity: "info", audience: "seller" },
  seller_exit_completed: { severity: "info", audience: "seller" },
  subscription_charged: { severity: "info", audience: "payer" },
};

export interface BuildEventInput {
  /** Supply for storage-generated ids; otherwise derived deterministically. */
  id?: EventId;
  householdId: HouseholdId;
  type: HouseholdEventType;
  actorId?: MemberId | null;
  subjectId?: string | null;
  amountKobo?: number | null;
  message: string;
  /** Overrides the alert-policy defaults (record-only types stay info/household). */
  severity?: AlertSeverity;
  audience?: EventAudience;
  createdAt: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export function buildEvent(input: BuildEventInput): HouseholdEvent {
  assertId(input.householdId, "householdId");
  parseTimeMs(input.createdAt, "createdAt");
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (!message) throw new CoreError("invalid_input", "event message must be non-empty");
  if (message.length > 280) throw new CoreError("invalid_input", "event message is too long");
  if (input.amountKobo !== undefined && input.amountKobo !== null) {
    assertKobo(input.amountKobo);
  }
  const policy = EVENT_ALERT_POLICY[input.type];
  const actorId = input.actorId ?? null;
  const subjectId = input.subjectId ?? null;
  const amountKobo = input.amountKobo ?? null;
  const id =
    input.id ??
    `evt_${sha256Hex(
      [
        "houserules:event:v1",
        input.householdId,
        input.type,
        actorId ?? "",
        subjectId ?? "",
        amountKobo ?? "",
        input.createdAt,
        message,
      ].join("|"),
    ).slice(0, 32)}`;
  assertId(id, "event id");
  return {
    id,
    householdId: input.householdId,
    type: input.type,
    actorId,
    subjectId,
    amountKobo,
    message,
    severity: input.severity ?? policy?.severity ?? "info",
    audience: input.audience ?? policy?.audience ?? "household",
    createdAt: input.createdAt,
    metadata: { ...(input.metadata ?? {}) },
  };
}

/** The alert for a record, or null when the record is record-only. */
export function alertForEvent(event: HouseholdEvent): Alert | null {
  if (!EVENT_ALERT_POLICY[event.type]) return null;
  return {
    id: `${event.id}:alert`,
    eventId: event.id,
    householdId: event.householdId,
    type: event.type,
    severity: event.severity,
    audience: event.audience,
    message: event.message,
    amountKobo: event.amountKobo,
    createdAt: event.createdAt,
    readAt: null,
  };
}

export function alertsForEvents(events: readonly HouseholdEvent[]): Alert[] {
  const alerts: Alert[] = [];
  for (const event of events) {
    const alert = alertForEvent(event);
    if (alert) alerts.push(alert);
  }
  return alerts;
}

/** Chronological record order (stable for equal timestamps). */
export function sortEvents(events: readonly HouseholdEvent[]): HouseholdEvent[] {
  return [...events].sort((a, b) => {
    const byTime = parseTimeMs(a.createdAt) - parseTimeMs(b.createdAt);
    return byTime !== 0 ? byTime : a.id.localeCompare(b.id);
  });
}

export function eventsForAudience(
  events: readonly HouseholdEvent[],
  audience: EventAudience,
): HouseholdEvent[] {
  // Household-wide records are visible to every member audience.
  return sortEvents(events.filter((e) => e.audience === audience || e.audience === "household"));
}

export function markAlertRead(alert: Alert, readAt: string): Alert {
  parseTimeMs(readAt, "readAt");
  if (alert.readAt) return alert;
  return { ...alert, readAt };
}
