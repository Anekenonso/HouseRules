"use client";
import { useMemo, useState } from "react";
import { DEMO } from "@/lib/demo-data";
import { formatNaira } from "@/lib/money/format";
import { refusalCopy } from "@/lib/stellar/refusal";
import { Card, Eyebrow } from "./ui";
type Result = { ok: true } | { ok: false; code: string };
export function SpenderPay() {
  const [sellerId, setSellerId] = useState("adaeze");
  const [amount, setAmount] = useState(2450);
  const [paused, setPaused] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const seller = DEMO.sellers.find(s=>s.id===sellerId) ?? DEMO.sellers[0];
  const leftNow = DEMO.payer.capKobo - DEMO.payer.spentKobo;
  const leftAfter = useMemo(()=> leftNow - amount*100, [leftNow, amount]);
  function confirm() {
    if (paused) return setResult({ ok:false, code:"paused" });
    if (!seller.approved) return setResult({ ok:false, code:"recipient_not_allowed" });
    if (amount*100 > leftNow) return setResult({ ok:false, code:"spending_limit_exceeded" });
    return setResult({ ok:true });
  }
  const refusal = result && !result.ok ? refusalCopy(result.code) : null;
  return (<div className="space-y-3">
    <Card><Eyebrow>Spender \u00b7 pick \u2013 amount \u2013 confirm</Eyebrow>
      <p className="mt-2 text-sm text-black/60">Left to spend now</p><p className="text-4xl font-extrabold">{formatNaira(leftNow)}</p>
      <fieldset className="mt-4"><legend className="text-sm font-bold">1. Pick a seller</legend>
      <div className="mt-2 space-y-2">{DEMO.sellers.map(s=>(<label key={s.id} className={`flex cursor-pointer items-center justify-between rounded-2xl border px-4 py-3 ${sellerId===s.id?"border-pine bg-mint":"border-black/10"}`}>
        <span><span className="block font-semibold">{s.name}</span><span className="block text-sm text-black/60">{s.detail}</span></span>
        <input type="radio" name="seller" checked={sellerId===s.id} onChange={()=>{setSellerId(s.id);setResult(null);}} /></label>))}</div></fieldset>
      <label className="mt-4 block text-sm font-bold" htmlFor="amt">2. Amount (\u20A6)</label>
      <input id="amt" type="number" min={1} value={amount} onChange={e=>{setAmount(Number(e.target.value));setResult(null);}} className="mt-1 w-full rounded-2xl border border-black/15 px-4 py-3 text-lg font-bold" />
      <p className="mt-2 text-sm text-black/70">Left after this: <strong>{formatNaira(leftAfter)}</strong>{leftAfter<0 ? " \u2014 over the cap" : ""}</p>
      <label className="mt-3 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={paused} onChange={e=>{setPaused(e.target.checked);setResult(null);}} /> Simulate payer paused spending</label>
      <button type="button" onClick={confirm} className="mt-4 w-full rounded-2xl bg-pine px-5 py-4 text-base font-bold text-white">3. Confirm payment (demo)</button>
      <p className="mt-2 text-xs text-black/60">No cash in hand, no change to argue over. Money would go directly to the approved seller; the spender never holds it.</p>
    </Card>
    {result?.ok && <Card className="bg-mint"><h2 className="text-xl font-extrabold">Approved in this demo</h2><p className="mt-1 text-sm">{formatNaira(amount*100)} to {seller.name}. Simulated \u2014 no hash, no real payment. A real approved payment would show its public receipt number here.</p></Card>}
    {refusal && <Card className="bg-clay-soft"><h2 className="text-xl font-extrabold">Refused: {refusal.title}</h2><p className="mt-1 text-sm">{refusal.plain}</p><p className="mt-1 text-sm font-semibold">{refusal.nextStep}</p><p className="mt-2 text-xs text-black/60">Simulated refusal \u2014 no hash, balances unchanged, never pitched as rejection proof.</p></Card>}
  </div>);
}
