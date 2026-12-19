import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildPaymentReceipt,
  isReceiptForActor,
} from "@/lib/testnet/payment-receipt";

const ui = readFileSync("src/components/testnet-flow.tsx", "utf8");
const lib = readFileSync("src/lib/testnet/payment-receipt.ts", "utf8");
const hash = "06e0" + "a".repeat(60);
const spender = { householdId: "household-1", actorId: "spender-1", role: "spender" as const };
const payer = { householdId: "household-1", actorId: "payer-1", role: "payer" as const };

function receipt() {
  return buildPaymentReceipt({
    ...spender,
    status: "submitted",
    txHash: hash,
    amountLabel: "1 testnet USDC",
    sellerName: "Mama Ebuka Store",
    ruledBalanceLabel: "9 testnet USDC",
    sellerBalanceLabel: "1 testnet USDC",
    createdAtMs: 123,
  });
}

describe("role-scoped transient payment receipt", () => {
  it("keeps payment hash, balances, and next step together for the spender", () => {
    expect(receipt()).toMatchObject({
      title: "✓ Payment confirmed",
      actorId: "spender-1",
      role: "spender",
      hash,
      lines: [
        "Paid 1 testnet USDC to Mama Ebuka Store.",
        "Household balance: 9 testnet USDC.",
        "Mama Ebuka Store HouseRules balance: 1 testnet USDC.",
      ],
    });
    expect(receipt().nextStep).toContain("switch to seller");
  });

  it("is visible only to the actor who acted, never another role", () => {
    expect(isReceiptForActor(receipt(), spender)).toBe(true);
    expect(isReceiptForActor(receipt(), payer)).toBe(false);
    expect(
      isReceiptForActor(receipt(), { ...spender, actorId: "spender-2" }),
    ).toBe(false);
    expect(
      isReceiptForActor(receipt(), { ...spender, householdId: "household-2" }),
    ).toBe(false);
    expect(isReceiptForActor(null, spender)).toBe(false);
  });

  it("keeps refusal proof and unchanged-balance guidance", () => {
    const refusal = buildPaymentReceipt({
      ...spender,
      status: "failed_on_chain",
      txHash: hash,
      amountLabel: "2.1 testnet USDC",
      sellerName: "Mama Ebuka Store",
      refusal: { title: "Over daily cap", code: 3221 },
      proofArchived: true,
      ruledBalanceLabel: "9 testnet USDC",
      sellerBalanceLabel: "1 testnet USDC",
    });
    expect(refusal.title).toContain("Refusal recorded");
    expect(refusal.detail).toContain("saved on the proof page");
    expect(refusal.detail).toContain("balances unchanged");
    expect(isReceiptForActor(refusal, payer)).toBe(false);
  });

  it("never claims archived when the server did not archive the proof row", () => {
    const refusal = buildPaymentReceipt({
      ...spender,
      status: "failed_on_chain",
      txHash: hash,
      amountLabel: "0.1 testnet USDC",
      sellerName: "controlled test account (not an approved seller)",
      refusal: null,
      proofArchived: false,
      ruledBalanceLabel: "9 testnet USDC",
      sellerBalanceLabel: null,
    });
    expect(refusal.detail).toContain("not saved on the proof page");
    expect(refusal.detail).not.toContain("receipt saved on the proof page");
    expect(refusal.title).not.toContain("4108");
    const payment = buildPaymentReceipt({
      ...spender,
      status: "submitted",
      txHash: hash,
      amountLabel: "1 testnet USDC",
      sellerName: "Mama Ebuka Store",
      proofArchived: false,
      ruledBalanceLabel: "9 testnet USDC",
      sellerBalanceLabel: "1 testnet USDC",
    });
    expect(payment.detail).toContain("not saved on the proof page");
  });

  it("labels an archived refusal with no decoded code as reason-unknown", () => {
    const refusal = buildPaymentReceipt({
      ...spender,
      status: "failed_on_chain",
      txHash: hash,
      amountLabel: "2.1 testnet USDC",
      sellerName: "Mama Ebuka Store",
      refusal: null,
      proofArchived: true,
      ruledBalanceLabel: "9 testnet USDC",
      sellerBalanceLabel: "1 testnet USDC",
    });
    expect(refusal.detail).toContain("saved on the proof page");
    expect(refusal.detail).toContain("reason could not be read");
    expect(refusal.title).not.toContain("3221");
    // The client must pass the server result through, never substitute
    // the expected probe code/title.
    const pay = ui.slice(ui.indexOf("async function pay("), ui.indexOf("async function sellerTrustline"));
    expect(pay).toContain("refusal: result.refusal ?? null");
    expect(pay).toContain("proofArchived: result.proofArchived === true");
    expect(pay).not.toContain("seller not approved");
  });

  it("never persists receipts to local or session storage", () => {
    expect(lib).not.toContain("StorageKey");
    expect(lib).not.toContain("parsePaymentReceipt");
    expect(ui).not.toContain("paymentReceiptStorageKey");
    expect(ui).not.toContain("parsePaymentReceipt");
    // Legacy persisted receipts are deleted on load, never read back.
    expect(ui).toContain("clearLegacyReceiptStorage()");
    expect(ui).toContain("LEGACY_PAYMENT_RECEIPT_STORAGE_PREFIX");
    const pay = ui.slice(ui.indexOf("async function pay("), ui.indexOf("async function sellerTrustline"));
    expect(pay).not.toContain("localStorage.setItem");
    expect(pay).not.toContain("sessionStorage");
    expect(pay).toContain("actorId: data.actor.actorId");
    expect(pay).toContain("role: data.actor.role");
  });

  it("clears confirmations on role switch, recover, refresh, and new action", () => {
    const run = ui.slice(ui.indexOf("async function run("), ui.indexOf("async function createHousehold"));
    expect(run).toContain("clearConfirmations();");
    const switchRole = ui.slice(
      ui.indexOf("async function switchRole"),
      ui.indexOf("async function recoverRole"),
    );
    expect(switchRole).toContain("clearConfirmations();");
    const recoverRole = ui.slice(
      ui.indexOf("async function recoverRole"),
      ui.indexOf("function targetForRole"),
    );
    expect(recoverRole).toContain("clearConfirmations();");
    const refresh = ui.slice(
      ui.indexOf("async function refreshHousehold"),
      ui.indexOf("async function createHousehold"),
    );
    expect(refresh).toContain("clearConfirmations();");
    // Actor change in applyData drops a receipt/banner scoped to someone else.
    expect(ui).toContain("isReceiptForActor(current, next.actor) ? current : null");
    // Render is actor-guarded too, with a dismiss control.
    expect(ui).toContain("isReceiptForActor(paymentReceipt, actor) ? paymentReceipt : null");
    expect(ui).toContain('dismissLabel="Dismiss receipt"');
  });

  it("scopes action banners (pause/resume/revoke) to the acting role", () => {
    expect(ui).toContain("type ScopedBanner");
    expect(ui).toContain("scopedBanner.actorId === actor.actorId");
    expect(ui).toContain("scopedBanner.role === actor.role");
    expect(ui).toContain("onDismiss={dismissBanner}");
    const admin = ui.slice(ui.indexOf("async function admin("), ui.indexOf("async function pay("));
    expect(admin).toContain("Pause");
    expect(admin).toContain("confirmed on ${NETWORK.name}");
    // run() scopes the returned banner to the loaded actor: payer for admin.
    const run = ui.slice(ui.indexOf("async function run("), ui.indexOf("async function createHousehold"));
    expect(run).toContain("setScopedBanner(result && actor ? { ...actor, banner: result } : null)");
  });
});
