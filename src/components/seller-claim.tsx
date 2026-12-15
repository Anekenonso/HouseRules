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
import { Badge, Button, Card, Eyebrow, Field, inputClass, nairaInputToKobo, nowLabel } from "./ui";

const QUOTE_SECONDS = 60;

export function SellerClaim({ exit = false }: { exit?: boolean }) {
  const { state, dispatch } = useDemo();
  const [amount, setAmount] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(QUOTE_SECONDS);
  const [done, setDone] = useState<number | null>(null);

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
    <div className="space-y-3">
      <Card className="bg-pine-dark text-white">
        <Eyebrow className="text-mint">Seller claim balance</Eyebrow>
        <p className="mt-1 text-4xl font-extrabold">{formatNaira(state.sellerClaimKobo)}</p>
        <p className="text-sm text-white/80">
          Example balance in your on-chain claim address — dollars, not yet naira in a bank / OPay
          account. It grows here when the spender pays an approved claim seller in the demo.
        </p>
        <p className="mt-2 text-sm text-white/80">
          No app to install for small payments: claim link + fingerprint enrolment, target about 30
          seconds. Passkey support varies by phone — UNVERIFIED in this preview.
        </p>
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Payments received</h2>
          <Badge tone="amber">demo rows · no hash</Badge>
        </div>
        <ul className="mt-2 divide-y divide-black/5 text-sm">
          {state.sellerPayments.slice(0, 8).map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-3 py-3">
              <span>
                {p.label}
                <span className="block text-xs text-black/50">{p.at} · hash: none (simulated)</span>
              </span>
              <strong>{formatNaira(p.amountKobo)}</strong>
            </li>
          ))}
        </ul>
        <p className="text-xs text-black/60">
          Each real payment would link to its public receipt. These demo rows have no hash.
        </p>
      </Card>

      <Card>
        <Eyebrow>{exit ? "Exit · exact net before you confirm" : "Cash out when you choose"}</Eyebrow>
        {exit && (
          <div className="mt-3">
            <Field
              id="exit-amount"
              label="Amount to exit (₦)"
              hint={`Up to your claim balance of ${formatNaira(state.sellerClaimKobo)}. Leave as-is to exit it all.`}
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
        <dl className="mt-3 space-y-2 text-base">
          <div className="flex justify-between">
            <dt>{exit ? "You exit" : "Claim balance"}</dt>
            <dd className="font-bold">{formatNaira(amountKobo)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>Your cash-out fee</dt>
            <dd className="font-bold">− {formatNaira(quote?.feeKobo ?? 0)}</dd>
          </div>
          <div className="flex justify-between border-t border-black/10 pt-2 text-lg">
            <dt className="font-bold">Exactly to OPay / bank</dt>
            <dd className="font-extrabold text-pine-dark">{quote ? formatNaira(quote.netKobo) : "—"}</dd>
          </div>
        </dl>
        <p className="mt-2 text-sm text-black/70">
          {exit
            ? expired
              ? "Demo quote expired — refresh it before confirming, exactly as a live quote would require."
              : `Demo quote valid for ${secondsLeft}s. `
            : ""}
          You bear your own exit fee; HouseRules adds none and charges no percentage. Mock figures —
          a live quote and one completed exit are required before any bank-payout claim.
        </p>
        {overBalance && (
          <p className="mt-2 text-sm font-semibold text-clay">
            That is more than your claim balance of {formatNaira(state.sellerClaimKobo)}.
          </p>
        )}
        {exit ? (
          <>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                className="flex-1 py-4 text-base"
                disabled={!quote || overBalance || expired}
                onClick={() => {
                  if (!quote) return;
                  dispatch({ type: "exit-seller", amountKobo: quote.grossKobo, at: nowLabel() });
                  setDone(quote.netKobo);
                  setAmount("");
                }}
              >
                Confirm exit of {quote ? formatNaira(quote.netKobo) : "—"} (demo)
              </Button>
              <Button variant="ghost" onClick={() => setSecondsLeft(QUOTE_SECONDS)}>
                Refresh quote
              </Button>
            </div>
            {done !== null && (
              <p role="status" className="mt-3 rounded-2xl bg-amber-soft px-4 py-3 text-sm font-semibold">
                Demo exit of {formatNaira(done)} recorded and the claim balance reduced. Partner
                bank/OPay payout is pending and not live — no naira landed in any account.
              </p>
            )}
            <p className="mt-2 text-xs text-black/60">
              Keeping dollars or sending to your own wallet remain options; you choose when to exit.
            </p>
          </>
        ) : (
          <Link
            href="/seller/exit"
            className="mt-4 block rounded-2xl bg-pine px-5 py-4 text-center font-bold text-white"
          >
            See exact-net exit
          </Link>
        )}
      </Card>
    </div>
  );
}
