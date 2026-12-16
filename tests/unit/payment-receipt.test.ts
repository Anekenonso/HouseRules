import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildPaymentReceipt,
  parsePaymentReceipt,
  paymentReceiptStorageKey,
} from "@/lib/testnet/payment-receipt";

const ui = readFileSync("src/components/testnet-flow.tsx", "utf8");
const hash = "06e0" + "a".repeat(60);

describe("persistent payment receipt", () => {
  it("keeps payment hash, balances, and next step together", () => {
    const receipt = buildPaymentReceipt({
      householdId: "household-1",
      status: "submitted",
      txHash: hash,
      amountLabel: "1 testnet USDC",
      sellerName: "Mama Ebuka Store",
      ruledBalanceLabel: "9 testnet USDC",
      sellerBalanceLabel: "1 testnet USDC",
      createdAtMs: 123,
    });
    expect(receipt).toMatchObject({
      title: "✓ Payment confirmed",
      hash,
      lines: [
        "Paid 1 testnet USDC to Mama Ebuka Store.",
        "Ruled account balance: 9 testnet USDC.",
        "Mama Ebuka Store claim balance: 1 testnet USDC.",
      ],
    });
    expect(receipt.nextStep).toContain("switch to seller");
    expect(parsePaymentReceipt(JSON.stringify(receipt), "household-1")).toEqual(receipt);
    expect(parsePaymentReceipt(JSON.stringify(receipt), "other-household")).toBeNull();
    expect(paymentReceiptStorageKey("household-1")).toContain("household-1");
  });

  it("keeps refusal proof and unchanged-balance guidance", () => {
    const receipt = buildPaymentReceipt({
      householdId: "household-1",
      status: "failed_on_chain",
      txHash: hash,
      amountLabel: "2.1 testnet USDC",
      sellerName: "Mama Ebuka Store",
      refusal: { title: "Over daily cap", code: 3221 },
      ruledBalanceLabel: "9 testnet USDC",
      sellerBalanceLabel: "1 testnet USDC",
    });
    expect(receipt.title).toContain("Refusal recorded");
    expect(receipt.detail).toContain("balances unchanged");
    expect(receipt.nextStep).toContain("within the cap");
  });

  it("renders receipt separately so role-switch banner cannot overwrite it", () => {
    expect(ui).toContain("const [paymentReceipt, setPaymentReceipt]");
    expect(ui).toContain('<BannerView banner={banner} />');
    expect(ui).toContain("<BannerView banner={paymentReceipt} onDismiss={dismissPaymentReceipt} />");
    expect(ui).toContain("window.localStorage.setItem(\n        paymentReceiptStorageKey(receipt.householdId)");
    expect(ui).toContain("parsePaymentReceipt(");
    expect(ui).toContain("Dismiss receipt");
    const switchRole = ui.slice(ui.indexOf("async function switchRole"), ui.indexOf("async function recoverRole"));
    expect(switchRole).toContain("Now acting as");
    expect(switchRole).not.toContain("setPaymentReceipt(null)");
    expect(switchRole).not.toContain("removeItem(paymentReceiptStorageKey");
  });
});
