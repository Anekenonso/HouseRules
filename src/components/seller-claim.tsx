import Link from "next/link";
import { DEMO } from "@/lib/demo-data";
import { exactNetExit, formatNaira } from "@/lib/money/format";
import { Card, Eyebrow } from "./ui";
export function SellerClaim({ exit = false }: { exit?: boolean }) {
  const quote = exactNetExit(DEMO.sellerClaim.grossKobo, DEMO.sellerClaim.feeKobo, "2099-01-01T00:00:00.000Z");
  return (<div className="space-y-3">
    <Card className="bg-pine-dark text-white"><Eyebrow> Seller claim balance</Eyebrow>
      <p className="mt-1 text-4xl font-extrabold">{formatNaira(quote.grossKobo)}</p>
      <p className="text-sm text-white/80">Example balance in your on-chain claim address \u2014 dollars, not yet naira in a bank / OPay account.</p>
      <p className="mt-2 text-sm text-white/80">No app to install for small payments: claim link + fingerprint enrolment, target about 30 seconds. Passkey support varies by phone \u2014 UNVERIFIED in this scaffold.</p>
    </Card>
    <Card><h2 className="text-lg font-bold">Payments received (demo)</h2>
      <ul className="mt-2 divide-y divide-black/5 text-sm">
        <li className="flex justify-between py-3"><span>Adaeze Fabrics \u00b7 fabric order</span><strong>{formatNaira(245000)}</strong></li>
        <li className="flex justify-between py-3"><span>Family order \u00b7 delivery</span><strong>{formatNaira(755000)}</strong></li>
      </ul><p className="text-xs text-black/60">Each real payment would link to its public receipt. These demo rows have no hash.</p></Card>
    <Card><Eyebrow>{exit ? "Exit \u00b7 exact net before you confirm" : "Cash out when you choose"}</Eyebrow>
      <dl className="mt-3 space-y-2 text-base">
        <div className="flex justify-between"><dt>Claim balance</dt><dd className="font-bold">{formatNaira(quote.grossKobo)}</dd></div>
        <div className="flex justify-between"><dt>Your cash-out fee</dt><dd className="font-bold">\u2212 {formatNaira(quote.feeKobo)}</dd></div>
        <div className="flex justify-between border-t border-black/10 pt-2 text-lg"><dt className="font-bold">Exactly to OPay / bank</dt><dd className="font-extrabold text-pine-dark">{formatNaira(quote.netKobo)}</dd></div>
      </dl>
      <p className="mt-2 text-sm text-black/70">Demo quote \u2014 a live quote would show its expiry time and must be refreshed after it expires. You bear your own exit fee; HouseRules adds none and charges no percentage. Mock figures \u2014 a live quote and one completed exit are required before any bank-payout claim.</p>
      {exit
        ? <><button type="button" className="mt-4 w-full rounded-2xl bg-pine px-5 py-4 font-bold text-white">Confirm exit of {formatNaira(quote.netKobo)} (demo \u2014 disabled route)</button><p className="mt-2 text-xs text-black/60">Partner bank/OPay payout is pending and not live in this scaffold. Keeping dollars or sending to your own wallet remain options.</p></>
        : <Link href="/seller/exit" className="mt-4 block rounded-2xl bg-pine px-5 py-4 text-center font-bold text-white">See exact-net exit</Link>}
    </Card>
  </div>);
}
