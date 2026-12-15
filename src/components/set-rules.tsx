"use client";
import { useState } from "react";
import { formatNaira } from "@/lib/money/format";
import { Card, Eyebrow } from "./ui";
export function SetRules() {
  const [cap, setCap] = useState(15000);
  const [saved, setSaved] = useState(false);
  return (<div className="space-y-3"><Card>
    <Eyebrow>Set rules</Eyebrow><h2 className="mt-1 text-2xl font-extrabold">Only approved sellers, under a cap.</h2>
    <label className="mt-4 block text-sm font-bold" htmlFor="cap">Rolling spending cap (\u20A6)</label>
    <input id="cap" type="number" min={100} step={100} value={cap} onChange={(e)=>{setCap(Number(e.target.value));setSaved(false);}} className="mt-1 w-full rounded-2xl border border-black/15 px-4 py-3 text-lg font-bold" />
    <p className="mt-2 text-sm text-black/70">Plain meaning: Chidi can pay approved sellers up to <strong>{formatNaira(cap*100)}</strong> in the rolling window. Anything unapproved or over the cap is refused by the account itself.</p>
    <ul className="mt-3 space-y-1 text-sm"><li>\u2713 New seller: first-payment cap about \u20A61,000 + 24h cooling</li><li>\u2713 Any seller detail change = new seller, re-verify + cooling</li><li>\u2713 Pause or revoke in one tap; unused money stays yours</li></ul>
    <button type="button" onClick={()=>setSaved(true)} className="mt-4 w-full rounded-2xl bg-pine px-5 py-4 font-bold text-white">Save rules (demo)</button>
    {saved && <p role="status" className="mt-3 rounded-2xl bg-mint px-4 py-3 text-sm font-semibold">Demo only \u2014 nothing was written on-chain.</p>}
  </Card></div>);
}
