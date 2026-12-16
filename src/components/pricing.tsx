/**
 * Pricing: payer subscription only — ₦1,500/month family first,
 * ₦5,000/month business. No percentage fee, no seller transaction
 * fee, no spender fee; the seller bears only her own chosen cash-out
 * cost, shown exact-net before she confirms.
 */
import { DEMO } from "@/lib/demo-data";
import { formatNaira } from "@/lib/money/format";
import { Badge, Card, Eyebrow } from "./ui";

export function Pricing() {
  return (
    <div id="pricing" className="scroll-mt-4 space-y-3">
      <div>
        <Eyebrow>Simple flat pricing</Eyebrow>
        <h2 className="mt-1 text-2xl font-extrabold">Who pays what</h2>
        <p className="mt-1 text-sm text-black/70">
          No seller transaction fee. No spender fee. The seller only bears her own chosen cash-out
          cost, shown exact before she confirms.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {DEMO.pricing.map((p) => (
          <Card key={p.id} className={p.id === "family" ? "ring-2 ring-pine" : ""}>
            {p.id === "family" && (
              <p className="mb-2">
                <span className="inline-block rounded-full bg-lime px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-pine-dark">For families</span>
              </p>
            )}
            <h3 className="text-lg font-bold">{p.name}</h3>
            <p className="mt-1 text-3xl font-extrabold">
              {formatNaira(p.priceKobo)}
              <span className="text-sm font-semibold text-black/60"> /month</span>
            </p>
            <p className="text-sm text-black/60">{p.note}</p>
            <ul className="mt-3 space-y-1 text-sm">
              {p.features.map((f) => (
                <li key={f}>✓ {f}</li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      <Card>
        <h3 className="text-lg font-bold">And everyone else?</h3>
        <dl className="mt-2 space-y-2 text-sm">
          <div className="flex justify-between"><dt>Spender</dt><dd className="font-extrabold">Free</dd></div>
          <div className="flex justify-between"><dt>Seller monthly fee</dt><dd className="font-extrabold">Free</dd></div>
          <div className="flex justify-between"><dt>Percentage taken from payments</dt><dd className="font-extrabold">None</dd></div>
          <div className="flex justify-between"><dt>Seller cash-out fee</dt><dd className="font-extrabold">Paid by seller, shown upfront</dd></div>
        </dl>
        <p className="mt-2 text-sm text-black/70">
          The monthly fee is how HouseRules earns. We do not take a cut of each payment.
        </p>
      </Card>
      <p className="text-xs text-black/60">
        Anchors to test with real prepayments — willingness to pay is UNVERIFIED until someone
        actually pays.
      </p>
    </div>
  );
}
