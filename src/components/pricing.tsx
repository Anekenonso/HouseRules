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
    <div id="pricing" className="scroll-mt-4 space-y-4">
      <div>
        <Eyebrow>Simple flat pricing</Eyebrow>
        <h2 className="mt-1 text-2xl font-semibold">Who pays what</h2>
        <p className="mt-1 text-sm font-normal text-muted">
          No seller transaction fee. No spender fee. The seller only bears her own chosen cash-out
          cost, shown exact before she confirms.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {DEMO.pricing.map((p) => (
          <Card key={p.id} className={p.id === "family" ? "border-pine" : ""}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold">{p.name}</h3>
              {p.id === "family" && <Badge tone="mint">For families</Badge>}
            </div>
            <p className="mt-2 font-display text-3xl font-semibold leading-none tabular-nums">
              {formatNaira(p.priceKobo)}
              <span className="font-sans text-sm font-normal text-muted"> /month</span>
            </p>
            <p className="mt-1.5 text-sm font-normal text-muted">{p.note}</p>
            <ul className="mt-3 space-y-1.5 text-sm font-normal">
              {p.features.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0 text-pine" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m5 12 5 5L20 7" />
                  </svg>
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      <Card>
        <h3 className="text-base font-semibold">And everyone else?</h3>
        <dl className="mt-2 space-y-2 text-sm font-normal">
          <div className="flex justify-between"><dt className="text-muted">Spender</dt><dd className="font-medium">Free</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Seller monthly fee</dt><dd className="font-medium">Free</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Percentage taken from payments</dt><dd className="font-medium">None</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Seller cash-out fee</dt><dd className="font-medium">Paid by seller, shown upfront</dd></div>
        </dl>
        <p className="mt-3 text-sm font-normal text-muted">
          The monthly fee is how HouseRules earns. We do not take a cut of each payment.
        </p>
      </Card>
      <p className="text-xs font-normal text-muted">
        Starting prices to test with real prepayments — willingness to pay is still to be proven until someone
        actually pays.
      </p>
    </div>
  );
}
