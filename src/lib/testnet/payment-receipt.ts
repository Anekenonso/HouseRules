export type ReceiptRole = "payer" | "spender" | "seller";

export type PaymentReceipt = {
  householdId: string;
  actorId: string;
  role: ReceiptRole;
  kind: "success" | "info";
  title: string;
  detail: string;
  lines: string[];
  nextStep: string;
  hash: string;
  createdAtMs: number;
};

export const LEGACY_PAYMENT_RECEIPT_STORAGE_PREFIX =
  "houserules.testnet.payment-receipt.";

export function isReceiptForActor(
  receipt: PaymentReceipt | null,
  actor: { householdId: string; actorId: string; role: ReceiptRole } | null | undefined,
): receipt is PaymentReceipt {
  return Boolean(
    receipt &&
      actor &&
      receipt.householdId === actor.householdId &&
      receipt.actorId === actor.actorId &&
      receipt.role === actor.role,
  );
}

export function buildPaymentReceipt(input: {
  householdId: string;
  actorId: string;
  role: ReceiptRole;
  status: string;
  txHash: string;
  amountLabel: string;
  sellerName: string;
  refusal?: { title: string; code: number } | null;
  ruledBalanceLabel: string | null;
  sellerBalanceLabel: string | null;
  paymentCountAfter?: number;
  createdAtMs?: number;
}): PaymentReceipt {
  const submitted = input.status === "submitted";
  const refused = input.status === "failed_on_chain";
  const lines = [
    submitted
      ? `Paid ${input.amountLabel} to ${input.sellerName}.`
      : refused
        ? `Attempted ${input.amountLabel}; the rules refused it on-chain.`
        : `Attempted ${input.amountLabel} to ${input.sellerName}; status: ${input.status}.`,
    `Ruled account balance: ${input.ruledBalanceLabel ?? "refresh household to check"}.`,
    ...(input.sellerBalanceLabel
      ? [`${input.sellerName} claim balance: ${input.sellerBalanceLabel}.`]
      : []),
  ];
  return {
    householdId: input.householdId,
    actorId: input.actorId,
    role: input.role,
    kind: submitted || refused ? "success" : "info",
    title: submitted
      ? "✓ Payment confirmed"
      : refused
        ? `✓ Refusal recorded${input.refusal ? `: ${input.refusal.title} (${input.refusal.code})` : ""}`
        : `Payment ${input.status}`,
    detail: submitted
      ? "Testnet USDC moved to the seller claim address and a proof row was archived. No naira bank/OPay credit is claimed."
      : refused
        ? "Submitted refusal hash archived as proof; balances unchanged apart from the network fee."
        : "Check the proof hash before retrying, so the same payment is not sent twice.",
    lines,
    nextStep: submitted
      ? input.paymentCountAfter && input.paymentCountAfter > 1
        ? "Next: pay another approved seller, switch to seller to see the claim balance, or open the proof board."
        : "Next: switch to seller to see the claim balance, or record the refusal checks."
      : refused
        ? "Next: pay an approved seller within the cap, or switch to payer to pause/resume."
        : "Next: refresh the household and check the proof board before retrying.",
    hash: input.txHash,
    createdAtMs: input.createdAtMs ?? Date.now(),
  };
}

