export type RefusalReason = "unapproved_seller" | "over_cap" | "expired" | "revoked_or_paused";
export const REFUSAL_COPY: Record<RefusalReason, { title: string; plain: string; nextStep: string }> = {
  unapproved_seller: { title: "Seller not approved", plain: "This seller is not on the approved list, so the account refused the payment.", nextStep: "Ask the payer to add this seller first." },
  over_cap: { title: "Over the spending cap", plain: "This amount would go over the cap the payer set, so the account refused it.", nextStep: "Try a smaller amount, or ask the payer to raise the cap." },
  expired: { title: "Spending period ended", plain: "The time the payer allowed for spending has ended.", nextStep: "Ask the payer to extend it." },
  revoked_or_paused: { title: "Spending is paused", plain: "The payer paused or removed this spending permission.", nextStep: "Ask the payer to turn spending back on." },
};
/** Maps guard/policy error codes (demo + future on-chain codes) to plain reasons. Unknown codes return null, never a guessed reason. */
export function refusalReasonFromCode(code: string): RefusalReason | null {
  const c = code.trim().toLowerCase();
  if (["recipient_not_allowed","unapproved_seller","guard_not_allowlisted"].includes(c)) return "unapproved_seller";
  if (["spending_limit_exceeded","over_cap","cap_exceeded"].includes(c)) return "over_cap";
  if (["context_rule_expired","expired","valid_until_passed"].includes(c)) return "expired";
  if (["context_rule_removed","revoked","paused","signer_removed"].includes(c)) return "revoked_or_paused";
  return null;
}
export function refusalCopy(code: string) {
  const reason = refusalReasonFromCode(code);
  return reason ? { reason, ...REFUSAL_COPY[reason] } : null;
}
