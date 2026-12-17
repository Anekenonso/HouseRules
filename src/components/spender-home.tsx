"use client";
/**
 * Spender home: what's left to spend now, who they can pay, their
 * history (approved and refused, hashless in demo), and a way to
 * request a new seller for the payer to approve.
 */
import { useState } from "react";
import { DEMO } from "@/lib/demo-data";
import { formatNaira } from "@/lib/money/format";
import { remainingKobo, sellerStatusLabel } from "./demo-logic";
import { useDemo } from "./demo-state";
import { Avatar, Badge, Button, Card, Eyebrow, Field, PrimaryLink, inputClass, nowLabel } from "./ui";

export function SpenderHome() {
  const { state, dispatch } = useDemo();
  const [name, setName] = useState("");
  const [detail, setDetail] = useState("");
  const [sent, setSent] = useState(false);
  const left = remainingKobo(state);
  const history = state.records.filter((r) => r.status !== "info" || r.title.includes("spent so far"));

  return (
    <div className="space-y-4">
      <Card className="bg-pine-dark text-white">
        <p className="text-sm text-white/80">Hello, {DEMO.spender.name} · left to spend now</p>
        <p className="mt-1.5 font-display text-4xl font-semibold leading-none tabular-nums">{formatNaira(left)}</p>
        <p className="mt-2 text-sm font-normal text-white/80">
          {state.spenderStatus === "active" &&
            `At approved sellers only, under the ${formatNaira(state.capKobo)} cap (${state.windowLabel}). No cash to hold.`}
          {state.spenderStatus === "paused" && "Spending is paused by your payer. Payments will be refused until it resumes."}
          {state.spenderStatus === "revoked" && "Your spending permission was removed by your payer."}
        </p>
      </Card>

      <PrimaryLink href="/spender/pay">Pay a seller</PrimaryLink>

      <Card>
        <Eyebrow>Where you can pay</Eyebrow>
        <ul className="mt-2 divide-y divide-black/5">
          {state.sellers.map((s, i) => (
            <li key={s.id} className="flex items-start justify-between gap-3 py-3">
              <div className="flex items-center gap-3">
                <Avatar name={s.name} index={i} />
                <div>
                  <p className="font-semibold">{s.name}</p>
                  <p className="text-sm text-muted">{s.detail}</p>
                </div>
              </div>
              <Badge tone={s.status === "approved" ? "mint" : s.status === "unapproved" ? "clay" : "amber"}>
                {sellerStatusLabel(s.status)}
              </Badge>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <Eyebrow>Your history</Eyebrow>
        <h2 className="mt-1 text-base font-semibold">Payments and refusals</h2>
        <ul className="mt-2 divide-y divide-black/5">
          {history.slice(0, 8).map((r) => (
            <li key={r.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="font-medium">{r.title}</p>
                {r.amountKobo !== undefined && <p className="shrink-0 font-semibold tabular-nums">{formatNaira(r.amountKobo)}</p>}
              </div>
              <p className="text-sm font-normal text-muted">{r.detail}</p>
              <p className="mt-1 text-xs font-normal text-muted">{r.at} · no public receipt</p>
            </li>
          ))}
        </ul>
        <p className="text-xs font-normal text-muted">
          Refusals are shown plainly, with the reason — the account refused, not a person accusing you.
        </p>
      </Card>

      <Card>
        <Eyebrow>Request a seller</Eyebrow>
        <h2 className="mt-1 text-base font-semibold">Need a seller who is not listed?</h2>
        <p className="mt-1 text-sm font-normal text-muted">
          Ask your payer. If they approve, the seller cools for 24h and the first payment is capped
          at ₦1,000.
        </p>
        <div className="mt-3 space-y-4">
          <Field id="request-name" label="Seller name">
            <input id="request-name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </Field>
          <Field id="request-detail" label="What for? (optional)">
            <input id="request-detail" value={detail} onChange={(e) => setDetail(e.target.value)} className={inputClass} />
          </Field>
          <Button
            disabled={!name.trim()}
            onClick={() => {
              dispatch({ type: "request-seller", name, detail, at: nowLabel() });
              setName("");
              setDetail("");
              setSent(true);
            }}
          >
            Send request (demo)
          </Button>
          {sent && (
            <p role="status" className="text-sm font-semibold text-pine-dark">
              Request recorded — it appears on the payer rules screen for approval.
            </p>
          )}
        </div>
      </Card>

    </div>
  );
}
