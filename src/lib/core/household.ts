/**
 * Household state machine — the core of HouseRules.
 *
 * The payer is the sole owner: only the payer funds, invites, sets rules,
 * adds/removes sellers, pauses/revokes/reinstates a spender, and sweeps
 * remaining funds back. A spender is a delegate: they may only pay
 * payer-approved sellers, under a rolling cap, before the rules expiry.
 * Every command is pure — it takes a household and returns a new household
 * plus the records it produced; the input is never mutated. Callers persist
 * state + records and mirror the same rules on-chain (recipient guard +
 * spending-limit policy); this layer is the app-side source of truth and
 * must never promise more than the chain enforces.
 *
 * Seller cooling: a newly added seller is payable only up to a small
 * first-payment cap during the cooling window (default ₦1,000 / 24h);
 * after cooling the full rolling cap applies. There is no early activation
 * — cooling exists to slow down a socially-engineered seller addition.
 */

import { buildEvent, type HouseholdEvent } from "./events";
import {
  CoreError,
  MAX_SPENDERS,
  assertFirstName,
  assertId,
  assertPositiveKobo,
  parseTimeMs,
  toIso,
  type HouseholdId,
  type MemberId,
  type MemberRole,
  type PlanTier,
  type SellerId,
} from "./types";

export type HouseholdStatus = "active" | "paused" | "closed";
export type MemberStatus = "invited" | "active" | "paused" | "revoked";
export type SellerKind = "digital" | "biller" | "informal";
/** Stored seller status; "cooling" becomes effectively approved by time. */
export type SellerStatus = "cooling" | "approved" | "removed";

export interface Member {
  id: MemberId;
  householdId: HouseholdId;
  role: MemberRole;
  /** First name / role only. */
  firstName: string;
  status: MemberStatus;
  invitedAt: string;
  joinedAt: string | null;
  statusChangedAt: string;
}

export interface Seller {
  id: SellerId;
  householdId: HouseholdId;
  displayName: string;
  kind: SellerKind;
  status: SellerStatus;
  /** Payable ceiling while cooling (first-payment cap). */
  firstPaymentCapKobo: number;
  addedAt: string;
  coolingUntil: string;
  removedAt: string | null;
}

export interface SpendingRules {
  /** Rolling-window cap across all spenders of the household. */
  capKobo: number;
  windowHours: number;
  expiresAt: string;
  updatedAt: string;
}

export interface SpendEntry {
  intentId: string;
  spenderId: MemberId;
  sellerId: SellerId;
  amountKobo: number;
  at: string;
}

export interface Household {
  id: HouseholdId;
  planTier: PlanTier;
  status: HouseholdStatus;
  payerId: MemberId;
  /** Naira-equivalent accounting balance; on-chain asset is testnet USDC. */
  balanceKobo: number;
  rules: SpendingRules | null;
  members: Member[];
  sellers: Seller[];
  spendLog: SpendEntry[];
  totalSweptKobo: number;
  createdAt: string;
  updatedAt: string;
}

export interface HouseholdChange {
  household: Household;
  events: HouseholdEvent[];
}

export const DEFAULT_SELLER_COOLING_HOURS = 24;
export const DEFAULT_FIRST_PAYMENT_CAP_KOBO = 100_000; // ₦1,000
export const MAX_RULE_WINDOW_HOURS = 24 * 31;

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function clone(h: Household): Household {
  return {
    ...h,
    rules: h.rules ? { ...h.rules } : null,
    members: h.members.map((m) => ({ ...m })),
    sellers: h.sellers.map((s) => ({ ...s })),
    spendLog: h.spendLog.map((e) => ({ ...e })),
  };
}

function touch(h: Household, now: string): void {
  h.updatedAt = now;
}

function requirePayer(h: Household, actorId: MemberId): Member {
  assertId(actorId, "actorId");
  const actor = h.members.find((m) => m.id === actorId);
  if (!actor || actor.role !== "payer" || actor.id !== h.payerId) {
    throw new CoreError("not_payer", "only the payer (sole owner) may do this");
  }
  return actor;
}

function requireOpen(h: Household): void {
  if (h.status === "closed") {
    throw new CoreError("household_closed", "this household is closed");
  }
}

function findMember(h: Household, memberId: MemberId): Member {
  const member = h.members.find((m) => m.id === memberId);
  if (!member) throw new CoreError("member_not_found", `no member ${memberId} in this household`);
  return member;
}

function findSeller(h: Household, sellerId: SellerId): Seller {
  const seller = h.sellers.find((s) => s.id === sellerId);
  if (!seller) throw new CoreError("seller_not_found", `no seller ${sellerId} in this household`);
  return seller;
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

export function createHousehold(input: {
  id: HouseholdId;
  payerId: MemberId;
  payerFirstName: string;
  planTier: PlanTier;
  now: string;
}): HouseholdChange {
  assertId(input.id, "household id");
  assertId(input.payerId, "payerId");
  parseTimeMs(input.now);
  const payer: Member = {
    id: input.payerId,
    householdId: input.id,
    role: "payer",
    firstName: assertFirstName(input.payerFirstName, "payerFirstName"),
    status: "active",
    invitedAt: input.now,
    joinedAt: input.now,
    statusChangedAt: input.now,
  };
  const household: Household = {
    id: input.id,
    planTier: input.planTier,
    status: "active",
    payerId: input.payerId,
    balanceKobo: 0,
    rules: null,
    members: [payer],
    sellers: [],
    spendLog: [],
    totalSweptKobo: 0,
    createdAt: input.now,
    updatedAt: input.now,
  };
  return {
    household,
    events: [
      buildEvent({
        householdId: input.id,
        type: "household_created",
        actorId: input.payerId,
        subjectId: input.payerId,
        message: `${payer.firstName} created the household and is its sole owner.`,
        createdAt: input.now,
        metadata: { planTier: input.planTier },
      }),
    ],
  };
}

/** Payer funds the household. Allowed while paused; never once closed. */
export function fundHousehold(
  h: Household,
  input: { actorId: MemberId; amountKobo: number; now: string },
): HouseholdChange {
  requirePayer(h, input.actorId);
  requireOpen(h);
  assertPositiveKobo(input.amountKobo);
  parseTimeMs(input.now);
  const next = clone(h);
  next.balanceKobo += input.amountKobo;
  touch(next, input.now);
  return {
    household: next,
    events: [
      buildEvent({
        householdId: h.id,
        type: "household_funded",
        actorId: input.actorId,
        amountKobo: input.amountKobo,
        message: "The payer added money to the household.",
        createdAt: input.now,
      }),
    ],
  };
}

export function inviteSpender(
  h: Household,
  input: { actorId: MemberId; spenderId: MemberId; firstName: string; now: string },
): HouseholdChange {
  requirePayer(h, input.actorId);
  requireOpen(h);
  assertId(input.spenderId, "spenderId");
  parseTimeMs(input.now);
  if (h.members.some((m) => m.id === input.spenderId)) {
    throw new CoreError("member_exists", "that member id is already in this household");
  }
  const liveSpenders = h.members.filter(
    (m) => m.role === "spender" && m.status !== "revoked",
  ).length;
  if (liveSpenders >= MAX_SPENDERS[h.planTier]) {
    throw new CoreError(
      "spender_limit_reached",
      `the ${h.planTier} plan includes ${MAX_SPENDERS[h.planTier]} spender(s)`,
    );
  }
  const member: Member = {
    id: input.spenderId,
    householdId: h.id,
    role: "spender",
    firstName: assertFirstName(input.firstName),
    status: "invited",
    invitedAt: input.now,
    joinedAt: null,
    statusChangedAt: input.now,
  };
  const next = clone(h);
  next.members.push(member);
  touch(next, input.now);
  return {
    household: next,
    events: [
      buildEvent({
        householdId: h.id,
        type: "spender_invited",
        actorId: input.actorId,
        subjectId: input.spenderId,
        message: `${member.firstName} was invited to spend within the payer's rules.`,
        createdAt: input.now,
      }),
    ],
  };
}

export function acceptSpenderInvite(
  h: Household,
  input: { spenderId: MemberId; now: string },
): HouseholdChange {
  requireOpen(h);
  parseTimeMs(input.now);
  const next = clone(h);
  const member = findMember(next, input.spenderId);
  if (member.role !== "spender" || member.status !== "invited") {
    throw new CoreError("invalid_member_transition", "only an invited spender can accept");
  }
  member.status = "active";
  member.joinedAt = input.now;
  member.statusChangedAt = input.now;
  touch(next, input.now);
  return {
    household: next,
    events: [
      buildEvent({
        householdId: h.id,
        type: "spender_joined",
        actorId: input.spenderId,
        subjectId: input.spenderId,
        message: `${member.firstName} joined and can now pay approved sellers within the cap.`,
        createdAt: input.now,
      }),
    ],
  };
}

/** Set/replace the rolling cap + expiry. Payer only; expiry must be future. */
export function setRules(
  h: Household,
  input: {
    actorId: MemberId;
    capKobo: number;
    windowHours: number;
    expiresAt: string;
    now: string;
  },
): HouseholdChange {
  requirePayer(h, input.actorId);
  requireOpen(h);
  assertPositiveKobo(input.capKobo, "capKobo");
  if (
    !Number.isSafeInteger(input.windowHours) ||
    input.windowHours < 1 ||
    input.windowHours > MAX_RULE_WINDOW_HOURS
  ) {
    throw new CoreError("invalid_input", `windowHours must be 1..${MAX_RULE_WINDOW_HOURS}`);
  }
  const nowMs = parseTimeMs(input.now);
  if (parseTimeMs(input.expiresAt, "expiresAt") <= nowMs) {
    throw new CoreError("rules_expired", "rules expiry must be in the future");
  }
  const next = clone(h);
  next.rules = {
    capKobo: input.capKobo,
    windowHours: input.windowHours,
    expiresAt: input.expiresAt,
    updatedAt: input.now,
  };
  touch(next, input.now);
  return {
    household: next,
    events: [
      buildEvent({
        householdId: h.id,
        type: "rules_set",
        actorId: input.actorId,
        amountKobo: input.capKobo,
        message: "The payer set the spending cap and expiry.",
        createdAt: input.now,
        metadata: { windowHours: input.windowHours, expiresAt: input.expiresAt },
      }),
    ],
  };
}

// ---------------------------------------------------------------------------
// Sellers (payer-approved only; spenders can never add sellers)
// ---------------------------------------------------------------------------

export function addSeller(
  h: Household,
  input: {
    actorId: MemberId;
    sellerId: SellerId;
    displayName: string;
    kind: SellerKind;
    now: string;
    coolingHours?: number;
    firstPaymentCapKobo?: number;
  },
): HouseholdChange {
  requirePayer(h, input.actorId);
  requireOpen(h);
  assertId(input.sellerId, "sellerId");
  const nowMs = parseTimeMs(input.now);
  const displayName = typeof input.displayName === "string" ? input.displayName.trim() : "";
  if (!displayName || displayName.length > 80) {
    throw new CoreError("invalid_input", "seller displayName must be 1..80 characters");
  }
  const coolingHours = input.coolingHours ?? DEFAULT_SELLER_COOLING_HOURS;
  if (!Number.isSafeInteger(coolingHours) || coolingHours < 0 || coolingHours > 24 * 14) {
    throw new CoreError("invalid_input", "coolingHours must be 0..336");
  }
  const firstPaymentCapKobo = input.firstPaymentCapKobo ?? DEFAULT_FIRST_PAYMENT_CAP_KOBO;
  assertPositiveKobo(firstPaymentCapKobo, "firstPaymentCapKobo");
  const existing = h.sellers.find((s) => s.id === input.sellerId);
  if (existing && existing.status !== "removed") {
    throw new CoreError("seller_exists", "that seller is already on the approved list");
  }
  const seller: Seller = {
    id: input.sellerId,
    householdId: h.id,
    displayName,
    kind: input.kind,
    status: coolingHours === 0 ? "approved" : "cooling",
    firstPaymentCapKobo,
    addedAt: input.now,
    coolingUntil: toIso(nowMs + coolingHours * 3_600_000),
    removedAt: null,
  };
  const next = clone(h);
  // Re-adding a removed seller replaces the old record and re-cools.
  next.sellers = next.sellers.filter((s) => s.id !== input.sellerId);
  next.sellers.push(seller);
  touch(next, input.now);
  return {
    household: next,
    events: [
      buildEvent({
        householdId: h.id,
        type: "seller_added",
        actorId: input.actorId,
        subjectId: input.sellerId,
        message:
          coolingHours === 0
            ? `${displayName} was added to the approved sellers.`
            : `${displayName} was added to the approved sellers. Small first payments only while the cooling period runs.`,
        createdAt: input.now,
        metadata: { kind: input.kind, coolingUntil: seller.coolingUntil },
      }),
    ],
  };
}

export function removeSeller(
  h: Household,
  input: { actorId: MemberId; sellerId: SellerId; now: string },
): HouseholdChange {
  requirePayer(h, input.actorId);
  requireOpen(h);
  parseTimeMs(input.now);
  const next = clone(h);
  const seller = findSeller(next, input.sellerId);
  if (seller.status === "removed") {
    throw new CoreError("invalid_seller_transition", "that seller is already removed");
  }
  seller.status = "removed";
  seller.removedAt = input.now;
  touch(next, input.now);
  return {
    household: next,
    events: [
      buildEvent({
        householdId: h.id,
        type: "seller_removed",
        actorId: input.actorId,
        subjectId: input.sellerId,
        message: `${seller.displayName} was removed from the approved sellers.`,
        createdAt: input.now,
      }),
    ],
  };
}

/** Effective seller status at a moment: cooling completes by time alone. */
export function sellerStatusAt(seller: Seller, now: string): SellerStatus {
  if (seller.status === "cooling" && parseTimeMs(now) >= parseTimeMs(seller.coolingUntil)) {
    return "approved";
  }
  return seller.status;
}

export function approvedSellersAt(h: Household, now: string): Seller[] {
  return h.sellers.filter((s) => sellerStatusAt(s, now) !== "removed");
}

// ---------------------------------------------------------------------------
// Pause / revoke / reinstate / sweep
// ---------------------------------------------------------------------------

function transitionSpender(
  h: Household,
  input: { actorId: MemberId; spenderId: MemberId; now: string },
  from: MemberStatus[],
  to: MemberStatus,
  type: HouseholdEvent["type"],
  message: (m: Member) => string,
): HouseholdChange {
  requirePayer(h, input.actorId);
  requireOpen(h);
  parseTimeMs(input.now);
  const next = clone(h);
  const member = findMember(next, input.spenderId);
  if (member.role !== "spender") {
    throw new CoreError("invalid_member_transition", "the payer cannot be paused or revoked");
  }
  if (!from.includes(member.status)) {
    throw new CoreError(
      "invalid_member_transition",
      `cannot move a ${member.status} spender to ${to}`,
    );
  }
  member.status = to;
  member.statusChangedAt = input.now;
  touch(next, input.now);
  return {
    household: next,
    events: [
      buildEvent({
        householdId: h.id,
        type,
        actorId: input.actorId,
        subjectId: input.spenderId,
        message: message(member),
        createdAt: input.now,
      }),
    ],
  };
}

/** Instant pause: reversible, cap history kept. */
export function pauseSpender(
  h: Household,
  input: { actorId: MemberId; spenderId: MemberId; now: string },
): HouseholdChange {
  return transitionSpender(h, input, ["active"], "paused", "spender_paused", (m) =>
    `Spending for ${m.firstName} is paused. The payer can turn it back on.`,
  );
}

/** Reinstate is only from paused. A revoked spender must be re-invited. */
export function reinstateSpender(
  h: Household,
  input: { actorId: MemberId; spenderId: MemberId; now: string },
): HouseholdChange {
  return transitionSpender(h, input, ["paused"], "active", "spender_reinstated", (m) =>
    `Spending for ${m.firstName} is back on, within the same rules.`,
  );
}

/** Revoke is final for that member id (mirrors removing the context rule). */
export function revokeSpender(
  h: Household,
  input: { actorId: MemberId; spenderId: MemberId; now: string },
): HouseholdChange {
  return transitionSpender(
    h,
    input,
    ["invited", "active", "paused"],
    "revoked",
    "spender_revoked",
    (m) => `${m.firstName} can no longer spend from this household.`,
  );
}

export function pauseHousehold(
  h: Household,
  input: { actorId: MemberId; now: string },
): HouseholdChange {
  requirePayer(h, input.actorId);
  requireOpen(h);
  parseTimeMs(input.now);
  if (h.status === "paused") throw new CoreError("household_paused", "already paused");
  const next = clone(h);
  next.status = "paused";
  touch(next, input.now);
  return {
    household: next,
    events: [
      buildEvent({
        householdId: h.id,
        type: "household_paused",
        actorId: input.actorId,
        message: "The payer paused all spending from this household.",
        createdAt: input.now,
      }),
    ],
  };
}

export function resumeHousehold(
  h: Household,
  input: { actorId: MemberId; now: string },
): HouseholdChange {
  requirePayer(h, input.actorId);
  requireOpen(h);
  parseTimeMs(input.now);
  if (h.status !== "paused") {
    throw new CoreError("invalid_input", "only a paused household can be resumed");
  }
  const next = clone(h);
  next.status = "active";
  touch(next, input.now);
  return {
    household: next,
    events: [
      buildEvent({
        householdId: h.id,
        type: "household_resumed",
        actorId: input.actorId,
        message: "Spending from this household is back on.",
        createdAt: input.now,
      }),
    ],
  };
}

/**
 * Sweep: the payer, as sole owner, takes every remaining kobo back.
 * Closes the household and revokes every spender. Irreversible here —
 * a new household is created to start again.
 */
export function sweepHousehold(
  h: Household,
  input: { actorId: MemberId; now: string },
): HouseholdChange & { sweptKobo: number } {
  requirePayer(h, input.actorId);
  requireOpen(h);
  parseTimeMs(input.now);
  const next = clone(h);
  const sweptKobo = next.balanceKobo;
  next.balanceKobo = 0;
  next.totalSweptKobo += sweptKobo;
  next.status = "closed";
  for (const member of next.members) {
    if (member.role === "spender" && member.status !== "revoked") {
      member.status = "revoked";
      member.statusChangedAt = input.now;
    }
  }
  touch(next, input.now);
  return {
    household: next,
    sweptKobo,
    events: [
      buildEvent({
        householdId: h.id,
        type: "household_swept",
        actorId: input.actorId,
        amountKobo: sweptKobo,
        message: "The payer took the remaining money back and closed the household.",
        createdAt: input.now,
      }),
    ],
  };
}

// ---------------------------------------------------------------------------
// Payment evaluation + recording (rolling cap)
// ---------------------------------------------------------------------------

export type PaymentRefusalReason =
  | "unapproved_seller"
  | "over_cap"
  | "expired"
  | "revoked_or_paused"
  | "household_paused"
  | "household_closed"
  | "rules_not_set"
  | "insufficient_balance"
  | "invalid_amount";

export type PaymentEvaluation =
  | {
      ok: true;
      /** Cap headroom left after this payment, within the rolling window. */
      remainingCapKoboAfter: number;
      sellerCooling: boolean;
    }
  | { ok: false; reason: PaymentRefusalReason; detail: string };

/** Kobo spent inside the current rolling window (all spenders combined). */
export function rollingSpentKobo(h: Household, now: string): number {
  if (!h.rules) return 0;
  const nowMs = parseTimeMs(now);
  const windowStart = nowMs - h.rules.windowHours * 3_600_000;
  return h.spendLog
    .filter((e) => parseTimeMs(e.at) > windowStart && parseTimeMs(e.at) <= nowMs)
    .reduce((sum, e) => sum + e.amountKobo, 0);
}

export function remainingCapKobo(h: Household, now: string): number {
  if (!h.rules) return 0;
  return Math.max(0, h.rules.capKobo - rollingSpentKobo(h, now));
}

/**
 * Decide whether a spender payment is inside the rules right now.
 * Order matters for honest refusal copy: household state, spender state,
 * rules/expiry, seller approval/cooling, cap, then balance.
 */
export function evaluatePayment(
  h: Household,
  input: { spenderId: MemberId; sellerId: SellerId; amountKobo: number; now: string },
): PaymentEvaluation {
  const nowMs = parseTimeMs(input.now);
  if (!Number.isSafeInteger(input.amountKobo) || input.amountKobo <= 0) {
    return { ok: false, reason: "invalid_amount", detail: "amount must be positive integer kobo" };
  }
  if (h.status === "closed") {
    return { ok: false, reason: "household_closed", detail: "this household is closed" };
  }
  if (h.status === "paused") {
    return { ok: false, reason: "household_paused", detail: "the payer paused this household" };
  }
  const spender = h.members.find((m) => m.id === input.spenderId);
  if (!spender || spender.role !== "spender" || spender.status !== "active") {
    return {
      ok: false,
      reason: "revoked_or_paused",
      detail: "this spender is not active (invited, paused, revoked, or unknown)",
    };
  }
  if (!h.rules) {
    return { ok: false, reason: "rules_not_set", detail: "the payer has not set spending rules" };
  }
  if (nowMs >= parseTimeMs(h.rules.expiresAt)) {
    return { ok: false, reason: "expired", detail: "the spending period has ended" };
  }
  const seller = h.sellers.find((s) => s.id === input.sellerId);
  const sellerStatus = seller ? sellerStatusAt(seller, input.now) : "removed";
  if (!seller || sellerStatus === "removed") {
    return {
      ok: false,
      reason: "unapproved_seller",
      detail: "this seller is not on the payer's approved list",
    };
  }
  if (sellerStatus === "cooling" && input.amountKobo > seller.firstPaymentCapKobo) {
    return {
      ok: false,
      reason: "over_cap",
      detail: "this seller is still in the cooling period; only a small first payment is allowed",
    };
  }
  const spent = rollingSpentKobo(h, input.now);
  if (spent + input.amountKobo > h.rules.capKobo) {
    return {
      ok: false,
      reason: "over_cap",
      detail: "this amount would go over the rolling cap the payer set",
    };
  }
  if (input.amountKobo > h.balanceKobo) {
    return {
      ok: false,
      reason: "insufficient_balance",
      detail: "the household balance does not cover this amount",
    };
  }
  return {
    ok: true,
    remainingCapKoboAfter: h.rules.capKobo - spent - input.amountKobo,
    sellerCooling: sellerStatus === "cooling",
  };
}

/**
 * Record a confirmed payment against balance + rolling cap. Re-evaluates
 * the rules first (a payment that is no longer inside the rules must not
 * be recorded as spend) and is idempotent per intentId: replaying the same
 * intent returns the household unchanged with `duplicate: true`.
 */
export function recordSpend(
  h: Household,
  input: {
    intentId: string;
    spenderId: MemberId;
    sellerId: SellerId;
    amountKobo: number;
    now: string;
  },
): HouseholdChange & { duplicate: boolean } {
  assertId(input.intentId, "intentId");
  parseTimeMs(input.now);
  if (h.spendLog.some((e) => e.intentId === input.intentId)) {
    return { household: clone(h), events: [], duplicate: true };
  }
  const evaluation = evaluatePayment(h, input);
  if (!evaluation.ok) {
    const code =
      evaluation.reason === "over_cap"
        ? "over_cap"
        : evaluation.reason === "unapproved_seller"
          ? "unapproved_seller"
          : evaluation.reason === "insufficient_balance"
            ? "insufficient_balance"
            : evaluation.reason === "expired"
              ? "rules_expired"
              : evaluation.reason === "rules_not_set"
                ? "rules_not_set"
                : evaluation.reason === "household_closed"
                  ? "household_closed"
                  : evaluation.reason === "invalid_amount"
                    ? "invalid_amount"
                    : "spender_not_active";
    throw new CoreError(code, evaluation.detail);
  }
  const next = clone(h);
  next.balanceKobo -= input.amountKobo;
  next.spendLog.push({
    intentId: input.intentId,
    spenderId: input.spenderId,
    sellerId: input.sellerId,
    amountKobo: input.amountKobo,
    at: input.now,
  });
  // Bound the log: entries outside the rolling window no longer affect
  // the cap. (Durable history lives in records/proof rows, not here.)
  if (next.rules) {
    const windowStart = parseTimeMs(input.now) - next.rules.windowHours * 3_600_000;
    next.spendLog = next.spendLog.filter((e) => parseTimeMs(e.at) > windowStart);
  }
  touch(next, input.now);
  const seller = next.sellers.find((s) => s.id === input.sellerId);
  return {
    household: next,
    duplicate: false,
    events: [
      buildEvent({
        householdId: h.id,
        type: "payment_confirmed",
        actorId: input.spenderId,
        subjectId: input.sellerId,
        amountKobo: input.amountKobo,
        message: `Payment to ${seller?.displayName ?? "approved seller"} confirmed within the payer's rules.`,
        createdAt: input.now,
        metadata: { intentId: input.intentId },
      }),
    ],
  };
}
