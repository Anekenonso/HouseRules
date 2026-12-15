import { Card, Eyebrow } from "./ui";
export function ProofReceipt() {
  return (<Card>
    <Eyebrow>Proof receipt \u00b7 demo example</Eyebrow>
    <h2 className="mt-1 text-xl font-extrabold">What a receipt proves \u2014 and what it does not</h2>
    <dl className="mt-3 space-y-2 text-sm">
      <div className="flex justify-between gap-4"><dt className="text-black/60">Payment</dt><dd className="font-bold">\u20A62,450 to Adaeze Fabrics</dd></div>
      <div className="flex justify-between gap-4"><dt className="text-black/60">Receipt number (hash)</dt><dd className="font-mono text-xs">none \u2014 demo, nothing submitted</dd></div>
      <div className="flex justify-between gap-4"><dt className="text-black/60">Balances after a refusal</dt><dd className="font-bold">Unchanged</dd></div>
    </dl>
    <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">
      <div className="rounded-2xl bg-mint p-4"><h3 className="font-bold">A real hash proves</h3><ul className="mt-1 list-disc pl-5"><li>Money moved on-chain, or a submitted payment was refused</li><li>The account rules were enforced</li><li>Amount and destination (public on-chain)</li></ul></div>
      <div className="rounded-2xl bg-clay-soft p-4"><h3 className="font-bold">It does not prove</h3><ul className="mt-1 list-disc pl-5"><li>Naira landed in a bank / OPay account</li><li>Goods changed hands</li><li>Distinct real people, or willingness to pay</li></ul></div>
    </div>
    <p className="mt-3 text-sm text-black/70">Simulated refusals have no hash and are never pitched as rejection proof. Recorded refusals must be deliberately submitted failed transactions.</p>
  </Card>);
}
