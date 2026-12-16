export type PaymentReceipt = {
  householdId: string;
  kind: "success" | "info";
  title: string;
  detail: string;
  lines: string[];
  nextStep: string;
  hash: string;
  createdAtMs: number;
};

export function paymentReceiptStorageKey(householdId: string): string {
  return `houserules.testnet.payment-receipt.${householdId}`;
}

export function buildPaymentReceipt(input: {
  householdId: string;
  status: string;
  txHash: string;
  amountLabel: string;
  sellerName: string;
  refusal?: { title: string; code: number } | null;
  ruledBalanceLabel: string | null;
  sellerBalanceLabel: string | null;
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
    `${input.sellerName} claim balance: ${input.sellerBalanceLabel ?? "refresh household to check"}.`,
  ];
  return {
    householdId: input.householdId,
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
      ? "Next: switch to seller to see the claim balance, or record the unapproved and over-cap refusal checks."
      : refused
        ? "Next: pay an approved seller within the cap, or switch to payer to pause/resume."
        : "Next: refresh the household and check the proof board before retrying.",
    hash: input.txHash,
    createdAtMs: input.createdAtMs ?? Date.now(),
  };
}

export function parsePaymentReceipt(
  raw: string | null,
  householdId: string,
): PaymentReceipt | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PaymentReceipt>;
    if (
      value.householdId !== householdId ||
      (value.kind !== "success" && value.kind !== "info") ||
      typeof value.title !== "string" ||
      typeof value.detail !== "string" ||
      !Array.isArray(value.lines) ||
      value.lines.some((line) => typeof line !== "string") ||
      typeof value.nextStep !== "string" ||
      typeof value.hash !== "string" ||
      !/^[0-9a-f]{64}$/i.test(value.hash) ||
      typeof value.createdAtMs !== "number"
    ) {
      return null;
    }
    return value as PaymentReceipt;
  } catch {
    return null;
  }
}
