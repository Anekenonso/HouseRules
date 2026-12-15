/**
 * Refusal decoding: on-chain guard/policy error codes -> plain reasons.
 *
 * Proven on testnet (docs/SPIKE-EVIDENCE.md, docs/USDC-BYPASS-EVIDENCE.md):
 *   4108 RecipientNotAllowlisted  seller not approved
 *   3221 SpendingLimitExceeded    over the cap
 *   3016                          spending paused (signer removed)
 *   3000 ContextRuleNotFound      delegation revoked
 *
 * Honesty rule: a submitted-failure hash proves the transaction was
 * refused on-chain; the decoded code is our reading of the diagnostic
 * error, not something the hash alone proves. Unknown codes return
 * null, never a guessed reason. Simulated refusals have no hash and
 * must never be pitched as rejection proof.
 */
export type RefusalReason =
  | "unapproved_seller"
  | "over_cap"
  | "expired"
  | "paused"
  | "revoked"
  | "revoked_or_paused";

export const REFUSAL_COPY: Record<
  RefusalReason,
  { title: string; plain: string; nextStep: string }
> = {
  unapproved_seller: {
    title: "Seller not approved",
    plain: "This seller is not on the approved list, so the account refused the payment.",
    nextStep: "Ask the payer to add this seller first.",
  },
  over_cap: {
    title: "Over the spending cap",
    plain: "This amount would go over the cap the payer set, so the account refused it.",
    nextStep: "Try a smaller amount, or ask the payer to raise the cap.",
  },
  expired: {
    title: "Spending period ended",
    plain: "The time the payer allowed for spending has ended.",
    nextStep: "Ask the payer to extend it.",
  },
  paused: {
    title: "Spending is paused",
    plain: "The payer paused this spending permission, so the account refused the payment.",
    nextStep: "Ask the payer to turn spending back on.",
  },
  revoked: {
    title: "Spending permission removed",
    plain: "The payer removed this spending permission, so the account refused the payment.",
    nextStep: "Ask the payer to set up spending again.",
  },
  revoked_or_paused: {
    title: "Spending is paused",
    plain: "The payer paused or removed this spending permission.",
    nextStep: "Ask the payer to turn spending back on.",
  },
};

export interface RefusalCodeInfo {
  code: number;
  reason: RefusalReason;
  /** Contract error name where documented; null where we only have the code. */
  errorName: string | null;
}

export const REFUSAL_CODES: Readonly<Record<number, RefusalCodeInfo>> = {
  4108: { code: 4108, reason: "unapproved_seller", errorName: "RecipientNotAllowlisted" },
  3221: { code: 3221, reason: "over_cap", errorName: "SpendingLimitExceeded" },
  // 3016 observed for the paused path on testnet; no documented error
  // name in this repo, so none is claimed.
  3016: { code: 3016, reason: "paused", errorName: null },
  3000: { code: 3000, reason: "revoked", errorName: "ContextRuleNotFound" },
};

export function isKnownRefusalCode(code: unknown): code is number {
  return typeof code === "number" && Number.isInteger(code) && code in REFUSAL_CODES;
}

const STRING_CODE_REASONS: Record<string, RefusalReason> = {
  recipient_not_allowed: "unapproved_seller",
  recipientnotallowlisted: "unapproved_seller",
  unapproved_seller: "unapproved_seller",
  guard_not_allowlisted: "unapproved_seller",
  spending_limit_exceeded: "over_cap",
  spendinglimitexceeded: "over_cap",
  over_cap: "over_cap",
  cap_exceeded: "over_cap",
  context_rule_expired: "expired",
  expired: "expired",
  valid_until_passed: "expired",
  contextrulenotfound: "revoked",
  revoked: "revoked_or_paused",
  paused: "revoked_or_paused",
  context_rule_removed: "revoked_or_paused",
  signer_removed: "revoked_or_paused",
};

/**
 * Extract a known refusal code from diagnostic text such as
 * "Error(Contract, #4108)" or "contract error 3221". Only known codes
 * match, so unrelated numbers in a log line are never misread.
 */
export function extractRefusalCode(text: string): number | null {
  if (typeof text !== "string") return null;
  const contractError = text.match(/#\s*(\d{3,6})\b/);
  if (contractError && isKnownRefusalCode(Number(contractError[1]))) {
    return Number(contractError[1]);
  }
  for (const match of text.matchAll(/\b(\d{4})\b/g)) {
    const code = Number(match[1]);
    if (isKnownRefusalCode(code)) return code;
  }
  return null;
}

/** Maps guard/policy error codes (numeric or named) to plain reasons. */
export function refusalReasonFromCode(
  code: string | number,
): RefusalReason | null {
  if (typeof code === "number") {
    return isKnownRefusalCode(code) ? REFUSAL_CODES[code].reason : null;
  }
  const c = code.trim().toLowerCase();
  if (STRING_CODE_REASONS[c]) return STRING_CODE_REASONS[c];
  const numeric = extractRefusalCode(code);
  return numeric !== null ? REFUSAL_CODES[numeric].reason : null;
}

export interface DecodedRefusal {
  /** Numeric contract error code when known, else null. */
  code: number | null;
  errorName: string | null;
  reason: RefusalReason;
  title: string;
  plain: string;
  nextStep: string;
}

/** Full decode for API/proof rows. Null for unknown codes, never guessed. */
export function decodeRefusal(code: string | number): DecodedRefusal | null {
  const reason = refusalReasonFromCode(code);
  if (!reason) return null;
  const numeric =
    typeof code === "number"
      ? isKnownRefusalCode(code)
        ? code
        : null
      : extractRefusalCode(code);
  return {
    code: numeric,
    errorName: numeric !== null ? REFUSAL_CODES[numeric].errorName : null,
    reason,
    ...REFUSAL_COPY[reason],
  };
}

export function refusalCopy(code: string | number) {
  const decoded = decodeRefusal(code);
  return decoded
    ? {
        reason: decoded.reason,
        title: decoded.title,
        plain: decoded.plain,
        nextStep: decoded.nextStep,
      }
    : null;
}
