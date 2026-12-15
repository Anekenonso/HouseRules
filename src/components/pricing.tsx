import { DEMO } from "@/lib/demo-data";
import { formatNaira } from "@/lib/money/format";
import { Card, Eyebrow } from "./ui";
export function Pricing() {
  return (<div className="space-y-3">
    <div><Eyebrow>Pricing</Eyebrow><h2 className="mt-1 text-2xl font-extrabold">The payer pays. No percentage fee.</h2>
    <p className="mt-1 text-sm text-black/70">No seller transaction fee. No spender fee. The seller only bears her own chosen cash-out cost, shown exact before she confirms.</p></div>
    <div className="grid gap-3 sm:grid-cols-2">
      {DEMO.pricing.map((p) => (<Card key={p.id} className={p.id === "family" ? "ring-2 ring-pine" : ""}>
        {p.id === "family" && <p className="mb-2 inline-block rounded-full bg-mint px-3 py-1 text-xs font-bold text-pine-dark">Family first</p>}
        <h3 className="text-lg font-bold">{p.name}</h3>
        <p className="mt-1 text-3xl font-extrabold">{formatNaira(p.priceKobo)}<span className="text-sm font-semibold text-black/60"> /month</span></p>
        <p className="text-sm text-black/60">{p.note}</p>
        <ul className="mt-3 space-y-1 text-sm">{p.features.map((f) => <li key={f}>\u2713 {f}</li>)}</ul>
      </Card>))}
    </div>
    <p className="text-xs text-black/60">Anchors to test with real prepayments \u2014 willingness to pay is UNVERIFIED until someone actually pays.</p>
  </div>);
}
