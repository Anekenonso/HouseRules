"use client";
/**
 * Seller claim balance + exact-net exit.
 *
 * The claim balance is dollars in the seller's on-chain claim address
 * — never described as naira in a bank/OPay account. Exit shows the
 * exact net before confirm; the seller bears her own cash-out fee,
 * HouseRules adds none and charges no percentage. Confirming records
 * a demo exit only: partner payout is not live, so no naira lands.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/money/format";
import { demoExitQuote } from "./demo-logic";
import { useDemo } from "./demo-state";
import { Badge, Button, Card, Eyebrow, Field, ResultPanel, inputClass, nairaInputToKobo, nowLabel } from "./ui";

const QUOTE_SECONDS = 60;

export function SellerClaim({ exit = false }: { exit?: boolean }) {
  const { state, dispatch } = useDemo();
  const [amount, setAmount] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(QUOTE_SECONDS);
  const [done, setDone] = useState<number | null>(null);
  const [destination, setDestination] = useState<"opay" | "bank">("opay");

  // Default the exit amount to the full claim balance once known.
  const amountKobo = amount === "" ? state.sellerClaimKobo : nairaInputToKobo(amount);
  const quote = demoExitQuote(amountKobo);
  const overBalance = amountKobo > state.sellerClaimKobo;
  const expired = secondsLeft <= 0;

  useEffect(() => {
    if (!exit || expired) return;
    const t = setInterval(() => setSecondsLeft((s) => Math.max(s - 1, 0)), 1000);
    return () => clearInterval(t);
  }, [exit, expired]);

  return (
    <div className="space-y-4">
      <Card className="bg-pine-dark text-white">
        <Eyebrow className="text-lime">Your money · waiting for you</Eyebrow>
        <p className="mt-1.5 font-display text-4xl font-semibold leading-none tabular-nums">{formatNaira(state.sellerClaimKobo)}</p>
        <p className="mt-2 text-sm font-normal text-white/80">
          From house payments you have received. Example HouseRules balance — dollars waiting for you, not yet naira in a bank / OPay account.
        </p>
        <p className="mt-2 text-sm font-normal text-white/80">
          You do not need to install any app. This page opens in your browser, and the money is yours. Open the link and set up your fingerprint — about 30 seconds.
        </p>
      </Card>

      <Card>
        <Eyebrow>{exit ? "Exit · exact net before you confirm" : "Cash out when you choose"}</Eyebrow>
        {exit && (
          <div className="mt-3">
            <Field
              id="exit-amount"
              label="Amount to exit (₦)"
              hint={`Up to your balance of ${formatNaira(state.sellerClaimKobo)}. Leave as-is to cash out it all.`}
            >
              <input
                id="exit-amount"
                inputMode="numeric"
                value={amount}
                placeholder={String(Math.round(state.sellerClaimKobo / 100))}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setDone(null);
                }}
                className={inputClass}
              />
            </Field>
          </div>
        )}
        <p className="mt-3 text-sm font-medium">Send it to</p>
        <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Cash-out destination">
          {([["opay", "OPay ····4821"], ["bank", "Bank account ····9034"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={destination === id} onClick={() => { setDestination(id); setDone(null); }} className={`min-h-12 rounded-xl px-3 py-3 text-sm font-semibold transition-colors ${destination === id ? "border border-pine bg-mint" : "border border-line bg-card-2 hover:border-pine/50"}`}>
              {label}
            </button>
          ))}
        </div>
        <dl className="mt-3 space-y-2 text-sm font-normal">
          <div className="flex justify-between">
            <dt className="text-muted">Your balance</dt>
            <dd className="font-medium tabular-nums">{formatNaira(amountKobo)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Cash-out fee (you pay this)</dt>
            <dd className="font-medium tabular-nums">− {formatNaira(quote?.feeKobo ?? 0)}</dd>
          </div>
          <div className="flex justify-between border-t border-line pt-3 text-lg">
            <dt className="font-semibold">You receive exactly</dt>
            <dd className="font-semibold text-pine-dark tabular-nums">{quote ? formatNaira(quote.netKobo) : "—"}</dd>
          </div>
        </dl>
        <p className="mt-2 text-sm text-muted">
          {exit
            ? expired
              ? "Demo quote expired — refresh it before confirming, exactly as a live quote would require."
              : `Demo quote valid for ${secondsLeft}s. `
            : ""}
          No monthly fee. No percentage taken from your sales. This one fee is the only cost, and you see it before you confirm. Mock figures —
          a live quote and one completed exit are required before any bank-payout claim.
        </p>
        {overBalance && (
          <p className="mt-2 text-sm font-semibold text-clay">
            That is more than your balance of {formatNaira(state.sellerClaimKobo)}.
          </p>
        )}
        {exit ? (
          <>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                variant="lime"
                className="flex-1 py-4 text-base"
                disabled={!quote || overBalance || expired}
                onClick={() => {
                  if (!quote) return;
                  dispatch({ type: "exit-seller", amountKobo: quote.grossKobo, at: nowLabel() });
                  setDone(quote.netKobo);
                  setAmount("");
                }}
              >
                Send {quote ? formatNaira(quote.netKobo) : "—"} to {destination === "opay" ? "OPay" : "bank"}
              </Button>
              <Button variant="ghost" onClick={() => setSecondsLeft(QUOTE_SECONDS)}>
                Refresh quote
              </Button>
            </div>
            {done !== null && (
              <div className="mt-3">
                <ResultPanel ok title="On its way">
                  <p className="mt-1 font-display text-4xl font-semibold leading-none tabular-nums">{formatNaira(done)}</p>
                  <p className="mt-1 text-sm">Fee exactly as shown. Partner bank/OPay payout is pending and not live — no naira landed in any account, and this example only reduced the balance shown here.</p>
                </ResultPanel>
              </div>
            )}
            <p className="mt-2 text-xs text-muted">
              Keeping dollars or sending to your own wallet remain options; you choose when to exit.
            </p>
          </>
        ) : (
          <Link
            href="/seller/exit"
            className="mt-4 block rounded-xl bg-pine px-5 py-3 text-center text-sm font-semibold text-white transition-colors hover:bg-pine-dark"
          >
            See exact-net exit
          </Link>
        )}
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Payments received</h2>
          <Badge tone="amber">example payments</Badge>
        </div>
        <ul className="mt-2 divide-y divide-black/5 text-sm">
          {state.sellerPayments.slice(0, 8).map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-3 py-3">
              <span>
                {p.label}
                <span className="block text-xs text-muted">{p.at} · no public receipt</span>
              </span>
              <strong className="font-semibold tabular-nums">{formatNaira(p.amountKobo)}</strong>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">
          Each real payment would link to its public receipt. These examples have no public receipt.
        </p>
      </Card>

    </div>
  );
}