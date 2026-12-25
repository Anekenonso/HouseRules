/**
 * Pricing: payer subscription only — ₦1,500/month family first,
 * ₦5,000/month business. No percentage or per-payment fee, no seller
 * transaction fee, no spender fee. The seller bears the Blink exit
 * fee, exact net shown before they confirm; only simple-KYC
 * withdrawal apps are recommended.
 */
import { NETWORK_LABELS } from "@/lib/network-labels";
import { Badge, Card, Eyebrow } from "./ui";

const PLANS = [
  {
    id: "family",
    name: "Family",
    price: "₦1,500",
    note: "Paid by the payer",
    features: ["1 spender to start", "Approved sellers + rolling cap", "Instant pause / revoke", "Public proof receipts"],
  },
  {
    id: "business",
    name: "Business",
    price: "₦5,000",
    note: "Per business, paid by the payer",
    features: ["3 spenders included", "Household staff / SME runner", "Approved sellers + rolling cap", "Public proof receipts"],
  },
] as const;

export function Pricing() {
  return (
    <div id="pricing" className="scroll-mt-4 space-y-4">
      <div>
        <Eyebrow>Simple flat pricing</Eyebrow>
        <h2 className="mt-1 text-2xl font-semibold">Who pays what</h2>
        <p className="mt-1 text-sm font-normal text-muted">
          No percentage taken from payments. No seller transaction fee. No
          spender fee. {NETWORK_LABELS.sellerExit}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {PLANS.map((p) => (
          <Card key={p.id} className={p.id === "family" ? "border-pine" : ""}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold">{p.name}</h3>
              {p.id === "family" && <Badge tone="mint">For families</Badge>}
            </div>
            <p className="mt-2 font-display text-3xl font-semibold leading-none tabular-nums">
              {p.price}
              <span className="font-sans text-sm font-normal text-muted"> /month</span>
            </p>
            <p className="mt-1.5 text-sm font-normal text-muted">{p.note}</p>
            <ul className="mt-3 space-y-1.5 text-sm font-normal">
              {p.features.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0 text-pine-dark" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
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
          <div className="flex justify-between gap-4"><dt className="text-muted">Seller cash-out (Blink exit fee)</dt><dd className="text-right font-medium">Paid by seller, exact net shown before confirm</dd></div>
        </dl>
        <p className="mt-3 text-sm font-normal text-muted">
          The monthly subscription is how HouseRules earns. We do not take a
          cut of each payment.
        </p>
      </Card>
    </div>
  );
}
