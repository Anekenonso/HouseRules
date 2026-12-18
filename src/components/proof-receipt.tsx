/**
 * Honest proof framing, shared by the home page and /proof.
 * A hash proves on-chain movement or a submitted refusal — never that
 * naira landed in a bank/OPay account, goods changed hands, or that
 * distinct real people paid.
 */
import { Badge, Card, Eyebrow } from "./ui";

export function ProofReceipt() {
  return (
    <Card>
      <Eyebrow>Example receipt</Eyebrow>
      <h2 className="mt-1 text-2xl font-semibold">Payment receipt</h2>
      <dl className="mt-3 space-y-2 text-sm font-normal">
        <div className="flex justify-between gap-4">
          <dt className="text-muted">Status</dt>
          <dd><Badge>Approved</Badge></dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted">Amount</dt>
          <dd className="font-medium tabular-nums">₦2,450</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted">Seller</dt>
          <dd className="font-medium">Adaeze Fabrics</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted">Rule checked</dt>
          <dd className="text-right font-medium">Approved seller, within cap</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted">Public reference</dt>
          <dd className="font-mono text-xs">none for this example</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted">Balances after a refusal</dt>
          <dd className="font-medium">Unchanged</dd>
        </div>
      </dl>
      <div className="mt-4 grid gap-3 text-sm font-normal sm:grid-cols-2">
        <div className="rounded-xl border border-pine/40 bg-card p-4">
          <h3 className="font-semibold">What this proves</h3>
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
        Example refusals have no public receipt. A recorded refusal must be a real submitted payment that the rules refused.
      </p>
    </Card>
  );
}
