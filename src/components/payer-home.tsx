"use client";
import { useState } from "react";
import Link from "next/link";
import { DEMO } from "@/lib/demo-data";
import { formatNaira, formatUsd } from "@/lib/money/format";
import { Card, Eyebrow } from "./ui";
export function PayerHome() {
  const [paused, setPaused] = useState(false);
  const left = DEMO.payer.capKobo - DEMO.payer.spentKobo;
  const pct = Math.round((DEMO.payer.spentKobo / DEMO.payer.capKobo) * 100);
  return (<div className="space-y-3">
    <Card className="bg-pine-dark text-white">
      <p className="text-sm text-white/80">Set aside for family spending</p>
      <p className="mt-1 text-4xl font-extrabold">{formatNaira(DEMO.payer.balanceKobo)}</p>
      <p className="text-sm text-white/80">about {formatUsd(DEMO.payer.balanceUsdCents)} \u00b7 dollars until seller exit</p>
      <div className="mt-4 h-3 overflow-hidden rounded-full bg-white/20"><div className="h-full bg-white" style={{ width: `${pct}%` }} /></div>
      <p className="mt-2 text-sm">{formatNaira(DEMO.payer.spentKobo)} spent of {formatNaira(DEMO.payer.capKobo)} rolling cap \u00b7 <strong>{formatNaira(left)} left to spend now</strong></p>
      <p className="text-xs text-white/70">Rolling cap, not a calendar-day reset. The next amount frees as older payments age out.</p>
    </Card>
    <Card>
      <Eyebrow>Spender</Eyebrow>
      <div className="mt-1 flex items-center justify-between gap-3"><div><h2 className="text-lg font-bold">{DEMO.spender.name}</h2><p className="text-sm text-black/60">{paused ? "Paused by you" : "Active \u00b7 can pay approved sellers only"}</p></div>
      <button type="button" onClick={() => setPaused(!paused)} className={`rounded-2xl px-4 py-3 font-bold text-white ${paused ? "bg-pine" : "bg-clay"}`}>{paused ? "Resume" : "Pause now"}</button></div>
      <p className="mt-2 text-xs text-black/60">Demo toggle only. In the product, pause/revoke removes the spender rule and bites next ledger \u2014 UNVERIFIED until the spike gate.</p>
    </Card>
    <Card>
      <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Approved sellers</h2><Link className="font-bold text-pine" href="/payer/rules">Set rules</Link></div>
      <ul className="mt-2 divide-y divide-black/5">{DEMO.sellers.filter(s=>s.approved).map(s=>(<li key={s.id} className="py-3"><p className="font-semibold">{s.name}</p><p className="text-sm text-black/60">{s.detail}</p></li>))}</ul>
    </Card>
  </div>);
}
