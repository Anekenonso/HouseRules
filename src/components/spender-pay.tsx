"use client";
/**
 * Spender pay flow: pick a seller → amount → confirm.
 *
 * The verdict comes from the shared demo rules (evaluatePayment), so
 * payer pause/revoke, cooling sellers, first-payment caps and the
 * rolling cap all refuse here exactly as the payer set them. Approved
 * and refused attempts are recorded in the shared feed/history;
 * simulated rows are hashless and labelled, never pitched as proof.
 */
import { useMemo, useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/money/format";
import { evaluatePayment, remainingKobo, sellerStatusLabel, type PaymentVerdict } from "./demo-logic";
import { useDemo } from "./demo-state";
import { Avatar, Badge, Button, Card, Eyebrow, ResultPanel, inputClass, nairaInputToKobo, nowLabel } from "./ui";

const QUICK_AMOUNTS = [500, 1500, 3500, 6000] as const;

export function SpenderPay() {
  const { state, dispatch } = useDemo();
  const [sellerId, setSellerId] = useState("adaeze");
  const [amount, setAmount] = useState("2450");
  const [result, setResult] = useState<{ verdict: PaymentVerdict; sellerName: string; amountKobo: number } | null>(null);

  const seller = state.sellers.find((s) => s.id === sellerId) ?? state.sellers[0];
  const amountKobo = nairaInputToKobo(amount);
  const leftNow = remainingKobo(state);
  const leftAfter = useMemo(() => leftNow - amountKobo, [leftNow, amountKobo]);
  const preview = seller ? evaluatePayment(state, seller.id, amountKobo) : null;

  function confirm() {
    if (!seller) return;
    const verdict = evaluatePayment(state, seller.id, amountKobo);
    dispatch({ type: "pay", sellerId: seller.id, amountKobo, at: nowLabel() });
    setResult({ verdict, sellerName: seller.name, amountKobo });
  }

  return (
    <div className="space-y-4">
      <Card>
        <Eyebrow>Spender · pick – amount – confirm</Eyebrow>
        <p className="mt-2 text-sm text-muted">Left to spend now</p>
        <p className="mt-1 font-display text-4xl font-semibold leading-none tabular-nums">{formatNaira(leftNow)}</p>
        {state.spenderStatus !== "active" && (
          <p className="mt-3 rounded-xl bg-clay-soft px-4 py-3 text-sm font-medium">
            Spending is {state.spenderStatus} by your payer — confirming will be refused, which is
            exactly what the account is for.
          </p>
        )}

        <fieldset className="mt-4">
          <legend className="text-sm font-medium">1. Pick a seller</legend>
          <div className="mt-2 space-y-2">
            {state.sellers.map((s, i) => (
              <label
                key={s.id}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-3 transition-colors ${
                  seller?.id === s.id ? "border-pine bg-mint" : "border-line bg-card hover:border-pine/40"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Avatar name={s.name} index={i} />
                  <span>
                  <span className="block font-medium">{s.name}</span>
                  <span className="block text-sm font-normal text-muted">{s.detail}</span>
                  <span className="mt-1 block">
                    <Badge tone={s.status === "approved" ? "mint" : s.status === "unapproved" ? "clay" : "amber"}>
                      {sellerStatusLabel(s.status)}
                      {s.firstPaymentCapKobo !== undefined && s.status === "approved"
                        ? ` · first ≤ ${formatNaira(s.firstPaymentCapKobo)}`
                        : ""}
                    </Badge>
                  </span>
                  </span>
                </span>
                <input
                  type="radio"
                  name="seller"
                  checked={seller?.id === s.id}
                  onChange={() => {
                    setSellerId(s.id);
                    setResult(null);
                  }}
                />
              </label>
            ))}
          </div>
        </fieldset>

        <label className="mt-4 block text-sm font-medium" htmlFor="amt">
          2. Amount (₦)
        </label>
        <input
          id="amt"
          inputMode="numeric"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setResult(null);
          }}
          className={`${inputClass} font-display text-3xl font-semibold leading-none tabular-nums`}
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {QUICK_AMOUNTS.map((n) => (
            <Button
              key={n}
              variant="ghost"
              className="min-h-10 px-3.5 py-2 text-sm tabular-nums"
              onClick={() => {
                setAmount(String(n));
                setResult(null);
              }}
            >
              ₦{n.toLocaleString("en-NG")}
            </Button>
          ))}
        </div>
        <p className="mt-2 text-sm text-muted">
          Left after this: <strong>{formatNaira(leftAfter)}</strong>
          {leftAfter < 0 ? " — over the cap" : ""}
          {preview && !preview.ok && amountKobo > 0 ? (
            <>
              {" "}· would be refused: <strong>{preview.title.toLowerCase()}</strong>
            </>
          ) : null}
        </p>

        <Button className="mt-4 w-full py-4 text-base" onClick={confirm}>
          Confirm payment
        </Button>
        <p className="mt-2 text-xs text-muted">
          No cash in hand, no change to argue over. Money would go directly to the approved seller;
          the spender never holds it. Try the unlisted seller, an amount over {formatNaira(leftNow)},
          or pause spending as the payer — each refusal is the rules working.
        </p>
      </Card>

      {result?.verdict.ok && (
        <ResultPanel ok title="Paid">
          <p className="mt-1 font-display text-4xl font-semibold leading-none tabular-nums">{formatNaira(result.amountKobo)}</p>
            <p className="mt-1 text-sm">
              {formatNaira(result.amountKobo)} to {result.sellerName}. Example — no public receipt, no real
              payment, and no naira landed anywhere. A real approved payment would show its public
              receipt number here; the seller balance and payer feed have updated in this example.
            </p>
            <p className="mt-2 flex justify-center gap-4 text-sm font-semibold text-pine-dark">
              <Link href="/seller/claim">See seller balance →</Link>
              <Link href="/proof">See the receipt →</Link>
            </p>
        </ResultPanel>
      )}
      {result && !result.verdict.ok && (
        <ResultPanel ok={false} title="Payment refused">
          <p className="mt-1 font-display text-4xl font-semibold leading-none tabular-nums">{formatNaira(result.amountKobo)}</p>
          <p className="mt-1 font-semibold">{result.verdict.title}</p>
            <p className="mt-1 text-sm">{result.verdict.plain}</p>
            <p className="mt-1 text-sm font-medium">{result.verdict.nextStep}</p>
            <p className="mt-2 text-xs text-muted">
              Example refusal — no public receipt, balances unchanged. A
              saved refusal must be a real payment attempt the rules refused (see the saved
              testnet rows on the proof page).
            </p>
            <p className="mt-2 text-sm font-semibold text-pine-dark"><Link href="/proof">See proof of this refusal →</Link></p>
        </ResultPanel>
      )}
    </div>
  );
}
