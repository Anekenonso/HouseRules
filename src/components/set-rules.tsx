"use client";
/**
 * Payer rules: rolling cap + window, add-seller with cooling and a
 * first-payment cap, approve/decline spender seller requests, remove
 * sellers, and pause/revoke/reinstate. Writes go to the shared demo
 * store only — nothing is written on-chain.
 */
import { useState } from "react";
import { DEMO } from "@/lib/demo-data";
import { formatNaira } from "@/lib/money/format";
import { sellerStatusLabel } from "./demo-logic";
import { useDemo } from "./demo-state";
import { SpenderControls } from "./spender-controls";
import { Avatar, Badge, Button, Card, Eyebrow, Field, inputClass, nairaInputToKobo, nowLabel } from "./ui";

const WINDOWS = ["rolling 24 hours", "rolling 7 days", "rolling 30 days"] as const;

export function SetRules() {
  const { state, dispatch } = useDemo();
  const [cap, setCap] = useState(String(Math.round(state.capKobo / 100)));
  const [windowLabel, setWindowLabel] = useState(state.windowLabel);
  const [saved, setSaved] = useState(false);
  const [sellerName, setSellerName] = useState("");
  const [sellerDetail, setSellerDetail] = useState("");
  const capKobo = nairaInputToKobo(cap);
  // Keep inputs in step when shared state hydrates/changes elsewhere
  // (React "adjust state during render" pattern, no effect needed).
  const [syncedRules, setSyncedRules] = useState({ capKobo: state.capKobo, windowLabel: state.windowLabel });
  if (syncedRules.capKobo !== state.capKobo || syncedRules.windowLabel !== state.windowLabel) {
    setSyncedRules({ capKobo: state.capKobo, windowLabel: state.windowLabel });
    setCap(String(Math.round(state.capKobo / 100)));
    setWindowLabel(state.windowLabel);
  }
  const requests = state.sellers.filter((s) => s.status === "requested");
  const listed = state.sellers.filter((s) => s.status !== "requested" && s.status !== "unapproved");

  return (
    <div className="space-y-4">
      <Card>
        <Eyebrow>Set rules</Eyebrow>
        <h2 className="mt-1 text-2xl font-semibold">Only approved sellers, under a cap</h2>
        <div className="mt-4 space-y-4">
          <div>
            <p className="text-sm font-medium">Daily cap for {DEMO.spender.name.split(",")[0]} (₦, rolling window)</p>
            <div className="mt-2 flex items-center justify-between gap-3">
              <button type="button" aria-label="Lower cap by ₦1,000" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line bg-card-2 text-2xl font-semibold text-pine-dark transition-colors hover:border-pine/50" onClick={() => { setCap(String(Math.max(1000, (capKobo / 100) - 1000))); setSaved(false); }}>−</button>
              <div className="text-center">
                <input id="cap" aria-label="Rolling spending cap in naira" inputMode="numeric" value={cap} onChange={(e) => { setCap(e.target.value); setSaved(false); }} className="w-36 bg-transparent text-center font-display text-3xl font-semibold leading-none tabular-nums outline-none" />
                <p className="mt-1 text-xs text-muted">per window, total · steps of ₦1,000</p>
              </div>
              <button type="button" aria-label="Raise cap by ₦1,000" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line bg-card-2 text-2xl font-semibold text-pine-dark transition-colors hover:border-pine/50" onClick={() => { setCap(String(Math.min(100000, (capKobo / 100) + 1000))); setSaved(false); }}>+</button>
            </div>
            <p className="mt-2 text-sm font-normal text-muted">Payments that would pass this amount are refused.</p>
          </div>
          <div>
            <p className="text-sm font-medium">These rules last until</p>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Cap window">
              {WINDOWS.map((w) => (
                <button key={w} type="button" aria-pressed={windowLabel === w} onClick={() => { setWindowLabel(w); setSaved(false); }} className={`min-h-11 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${windowLabel === w ? "bg-pine text-white" : "border border-line bg-card-2 hover:border-pine/50"}`}>
                  {w.replace("rolling ", "")}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs font-normal text-muted">Rolling window, not a calendar reset. After it, your spender cannot pay until you renew.</p>
          </div>
          <p className="text-sm font-normal text-muted">
            Plain meaning: {DEMO.spender.name.split(",")[0]} can pay approved sellers up to{" "}
            <strong className="font-semibold text-ink tabular-nums">{formatNaira(capKobo)}</strong> in any {windowLabel.replace("rolling ", "")} stretch.
            Anything unapproved or over the cap is refused by the account itself — no cash, no accusation.
          </p>
          <ul className="space-y-1.5 text-sm font-normal">
            <li>· New seller: {DEMO.newSeller.coolingLabel} + first payment capped at {formatNaira(DEMO.newSeller.firstPaymentCapKobo)}</li>
            <li>· Any seller detail change = new seller, check again + 24-hour wait</li>
            <li>· Pause or revoke in one tap; unused money stays yours</li>
          </ul>
          <Button
            className="w-full py-3 text-base"
            disabled={capKobo <= 0}
            onClick={() => {
              dispatch({ type: "set-cap", capKobo, windowLabel, at: nowLabel() });
              setSaved(true);
            }}
          >
            Save rules
          </Button>
          {saved && (
            <p role="status" className="rounded-xl bg-mint px-4 py-3 text-sm font-medium">
              Saved for this example. Chidi’s screen now uses this cap, straight away.
            </p>
          )}
        </div>
      </Card>

      {requests.length > 0 && (
        <Card>
          <Eyebrow>Seller requests</Eyebrow>
          <h2 className="mt-1 text-base font-semibold">Your spender asked for these</h2>
          <ul className="mt-2 divide-y divide-black/5">
            {requests.map((s) => (
              <li key={s.id} className="py-3">
                <p className="font-semibold">{s.name}</p>
                <p className="text-sm text-muted">{s.detail}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button onClick={() => dispatch({ type: "approve-request", sellerId: s.id, at: nowLabel() })}>
                    Approve → 24-hour wait
                  </Button>
                  <Button variant="ghost" onClick={() => dispatch({ type: "remove-seller", sellerId: s.id, at: nowLabel() })}>
                    Decline
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">
            Approving starts {DEMO.newSeller.coolingLabel}; the first payment is then capped at{" "}
            {formatNaira(DEMO.newSeller.firstPaymentCapKobo)}.
          </p>
        </Card>
      )}

      <Card>
        <Eyebrow>Add a seller</Eyebrow>
        <h2 className="mt-1 text-[17px] font-extrabold leading-[1.2]">Approved sellers only</h2>
        <div className="mt-3 space-y-[14px]">
          <Field id="seller-name" label="Seller name">
            <input
              id="seller-name"
              value={sellerName}
              onChange={(e) => setSellerName(e.target.value)}
              placeholder="e.g. Mama Nkechi Provisions"
              className={inputClass}
            />
          </Field>
          <Field id="seller-detail" label="What they sell (optional)">
            <input
              id="seller-detail"
              value={sellerDetail}
              onChange={(e) => setSellerDetail(e.target.value)}
              placeholder="Digital seller"
              className={inputClass}
            />
          </Field>
          <Button
            disabled={!sellerName.trim()}
            onClick={() => {
              dispatch({ type: "add-seller", name: sellerName, detail: sellerDetail, at: nowLabel() });
              setSellerName("");
              setSellerDetail("");
            }}
          >
            Add seller — starts 24-hour wait
          </Button>
          <p className="text-xs text-muted">
            Cooling protects against a rushed or coerced add: no payment can reach a new seller for{" "}
            {DEMO.newSeller.coolingLabel.replace(" cooling", "")}, and the first payment is capped at{" "}
            {formatNaira(DEMO.newSeller.firstPaymentCapKobo)}.
          </p>
        </div>
      </Card>

      <Card>
        <h2 className="text-[17px] font-extrabold leading-[1.2]">Your sellers</h2>
        <ul className="mt-2 divide-y divide-black/5">
          {listed.map((s, i) => (
            <li key={s.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Avatar name={s.name} index={i} />
                  <div>
                  <p className="font-semibold">{s.name}</p>
                  <p className="text-sm text-muted">
                    {s.detail}
                    {s.firstPaymentCapKobo !== undefined && s.status === "approved"
                      ? ` · first payment ≤ ${formatNaira(s.firstPaymentCapKobo)}`
                      : ""}
                  </p>
                  </div>
                </div>
                <Badge tone={s.status === "approved" ? "mint" : "amber"}>{sellerStatusLabel(s.status)}</Badge>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {s.status === "cooling" && (
                  <Button variant="ghost" onClick={() => dispatch({ type: "complete-cooling", sellerId: s.id, at: nowLabel() })}>
                    Finish wait (example)
                  </Button>
                )}
                <Button variant="ghost" onClick={() => dispatch({ type: "remove-seller", sellerId: s.id, at: nowLabel() })}>
                  Remove seller
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <SpenderControls />
    </div>
  );
}
