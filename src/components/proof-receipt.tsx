/**
 * Honest proof framing, shared by the home page and /proof.
 * A receipt proves on-chain movement or a submitted refusal — never
 * that naira landed in a bank/OPay account, goods changed hands, or
 * that distinct real people paid. No example figures here: real
 * receipts live on the proof board, the guided example is separate.
 */
import { NETWORK_LABELS } from "@/lib/network-labels";
import { Card, Eyebrow } from "./ui";

export function ProofReceipt() {
  return (
    <Card>
      <Eyebrow>Proof, not promises</Eyebrow>
      <h2 className="mt-1 text-2xl font-semibold">Every payment leaves a receipt</h2>
      <p className="mt-2 text-sm font-normal text-muted">
        Approved payments and submitted refusals both leave a public receipt
        anyone can check. Balances after a refusal are unchanged.
      </p>
      <div className="mt-4 grid gap-3 text-sm font-normal sm:grid-cols-2">
        <div className="rounded-xl border border-pine/40 bg-card p-4">
          <h3 className="font-semibold">What a receipt proves</h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>Money moved, or a submitted payment was refused</li>
            <li>The account rules were enforced</li>
            <li>Amount and destination</li>
          </ul>
        </div>
        <div className="rounded-xl border border-clay/40 bg-card p-4">
          <h3 className="font-semibold">What it does not prove</h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>Naira landed in a bank / OPay account</li>
            <li>Goods changed hands</li>
            <li>Distinct real people, or willingness to pay</li>
          </ul>
        </div>
      </div>
      <p className="mt-3 text-sm font-normal text-muted">
        {NETWORK_LABELS.sellerMoneyHonesty} Guided-example refusals have no
        public receipt; a recorded refusal is a real submitted payment that
        the rules refused.
      </p>
    </Card>
  );
}
