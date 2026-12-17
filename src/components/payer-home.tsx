"use client";
/**
 * Payer home: set-aside balance + rolling cap, demo funding quote,
 * spender invite, pause/revoke controls, approved sellers, sweep of
 * unused set-aside, and the live feed. All state is the shared demo
 * store, so changes show up on spender/seller/proof surfaces.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { DEMO } from "@/lib/demo-data";
import { formatNaira, formatUsd } from "@/lib/money/format";
import { fundQuoteUsdCents, remainingKobo, sellerStatusLabel, sweepableKobo } from "./demo-logic";
import { useDemo } from "./demo-state";
import { LiveFeed } from "./live-feed";
import { SpenderControls } from "./spender-controls";
import { Avatar, Badge, Button, Card, Eyebrow, Field, inputClass, nairaInputToKobo, nowLabel } from "./ui";

const QUOTE_SECONDS = 60;

function FundQuote() {
  const { dispatch } = useDemo();
  const [amount, setAmount] = useState("30000");
  const [secondsLeft, setSecondsLeft] = useState(QUOTE_SECONDS);
  const [funded, setFunded] = useState(false);
  const amountKobo = nairaInputToKobo(amount);
  const expired = secondsLeft <= 0;

  useEffect(() => {
    if (expired) return;
    const t = setInterval(() => setSecondsLeft((s) => Math.max(s - 1, 0)), 1000);
    return () => clearInterval(t);
  }, [expired]);

  return (
    <Card>
      <Eyebrow>Fund the set-aside</Eyebrow>
      <h2 className="mt-1 text-base font-semibold">Top up with a quote first</h2>
      <div className="mt-3 space-y-4">
        <Field id="fund-amount" label="Amount to set aside (₦)">
          <input
            id="fund-amount"
            inputMode="numeric"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              setFunded(false);
            }}
            className={inputClass}
          />
        </Field>
        <div className="rounded-2xl bg-mint px-4 py-3 text-sm">
          <p>
            You set aside <strong>{formatNaira(amountKobo)}</strong> ≈{" "}
            <strong>{formatUsd(fundQuoteUsdCents(amountKobo))}</strong> held as dollars until a
            seller exits.
          </p>
          <p className="mt-1 text-muted">
            Demo rate ₦{DEMO.demoNairaPerUsd.toLocaleString("en-NG")} ≈ $1 ·{" "}
            {expired ? "quote expired — refresh for a new one" : `quote valid for ${secondsLeft}s`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={expired || amountKobo <= 0}
            onClick={() => {
              dispatch({ type: "fund", amountKobo, at: nowLabel() });
              setFunded(true);
            }}
          >
            Fund {amountKobo > 0 ? formatNaira(amountKobo) : ""} (demo)
          </Button>
          <Button variant="ghost" onClick={() => setSecondsLeft(QUOTE_SECONDS)}>
            Refresh quote
          </Button>
        </div>
        {funded && (
          <p role="status" className="text-sm font-semibold text-pine-dark">
            Demo funding recorded in the feed below — no money moved.
          </p>
        )}
      </div>
    </Card>
  );
}

function InviteSpender() {
  const { state, dispatch } = useDemo();
  const [name, setName] = useState(DEMO.spender.name.split(",")[0]);
  const [contact, setContact] = useState("");
  const invite = state.invite;
  return (
    <Card>
      <Eyebrow>Invite your spender</Eyebrow>
      <h2 className="mt-1 text-base font-semibold">One link, fingerprint setup</h2>
      <p className="mt-1 text-sm font-normal text-muted">
        Family first: invite a child, parent, or household member. They never hold cash — they can
        only pay sellers you approved, under your cap.
      </p>
      <div className="mt-3 space-y-4">
        <Field id="invite-name" label="Spender name">
          <input id="invite-name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>
        <Field id="invite-contact" label="Phone or WhatsApp (demo only — not sent)">
          <input
            id="invite-contact"
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            placeholder="0803 000 0000"
            className={inputClass}
          />
        </Field>
        <Button
          disabled={!name.trim()}
          onClick={() => dispatch({ type: "invite", name: name.trim(), contact: contact.trim(), at: nowLabel() })}
        >
          Send invite (demo)
        </Button>
        {invite && (
          <div role="status" className="rounded-2xl bg-amber-soft px-4 py-3 text-sm">
            <p className="font-semibold">
              Invite for {invite.name}: {invite.status}
              {invite.contact ? ` · ${invite.contact}` : ""}
            </p>
            <p className="mt-1 break-all font-mono text-xs">
              houserules.example/invite/demo-{invite.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}
            </p>
            {invite.status === "pending" && (
              <Button
                variant="ghost"
                className="mt-2"
                onClick={() => dispatch({ type: "invite-accepted", at: nowLabel() })}
              >
                Simulate acceptance
              </Button>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

export function PayerHome() {
  const { state, dispatch } = useDemo();
  const left = remainingKobo(state);
  const sweepable = sweepableKobo(state);
  const pct = state.capKobo > 0 ? Math.min(100, Math.round((state.spentKobo / state.capKobo) * 100)) : 0;
  const visibleSellers = state.sellers.filter((s) => s.status !== "unapproved");

  return (
    <div className="space-y-4">
      <Card className="bg-pine-dark text-white">
        <p className="text-sm text-white/80">Balance · you own this money · {DEMO.payer.name}</p>
        <p className="mt-1.5 font-display text-4xl font-semibold leading-none tabular-nums">{formatNaira(state.balanceKobo)}</p>
        <p className="mt-2 text-sm font-normal text-white/80">
          Your spender can only spend it by your rules. Nobody else can move it. About {formatUsd(fundQuoteUsdCents(state.balanceKobo))} held as dollars until a seller exits.
        </p>
        <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-white/20" aria-hidden="true">
          <div className="cap-fill h-full w-full bg-lime" style={{ transform: `scaleX(${pct / 100})` }} />
        </div>
        <p className="mt-2 text-sm font-normal tabular-nums">
          {formatNaira(state.spentKobo)} spent of {formatNaira(state.capKobo)} cap ({state.windowLabel}) ·{" "}
          <strong className="font-semibold">{formatNaira(left)} left to spend now</strong>
        </p>
        <p className="mt-1 text-xs text-white/70">
          Rolling cap, not a calendar-day reset. Amounts free up as older payments age out.
        </p>
      </Card>

      <SpenderControls />

      <Card>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Sellers</h2>
          <Link className="text-sm font-medium text-pine underline" href="/payer/rules">
            Change rules or sellers →
          </Link>
        </div>
        <ul className="mt-2 divide-y divide-black/5">
          {visibleSellers.map((s, i) => (
            <li key={s.id} className="flex items-start justify-between gap-3 py-3">
              <div className="flex items-center gap-3">
                <Avatar name={s.name} index={i} />
                <div>
                  <p className="font-medium">{s.name}</p>
                  <p className="text-sm font-normal text-muted">{s.detail}</p>
                </div>
              </div>
              <Badge tone={s.status === "approved" ? "mint" : "amber"}>{sellerStatusLabel(s.status)}</Badge>
            </li>
          ))}
        </ul>
      </Card>

      <LiveFeed />
      <FundQuote />
      <InviteSpender />

      <Card>
        <Eyebrow>Unused money stays yours</Eyebrow>
        <h2 className="mt-1 text-base font-semibold tabular-nums">Sweep back {formatNaira(sweepable)}</h2>
        <p className="mt-1 text-sm font-normal text-muted">
          Everything above what {DEMO.spender.name.split(",")[0]} could still spend can return to
          you{state.spenderStatus === "revoked" ? " — after a revoke, that is the whole balance" : ""}.
        </p>
        <Button
          className="mt-3"
          variant="ghost"
          disabled={sweepable <= 0}
          onClick={() => dispatch({ type: "sweep", at: nowLabel() })}
        >
          Sweep {formatNaira(sweepable)} back (demo)
        </Button>
      </Card>

      <Card className="border-pine">
        <p className="text-sm text-muted">Family plan</p>
        <p className="mt-1 font-display text-3xl font-semibold leading-none tabular-nums">₦1,500<span className="font-sans text-sm font-normal text-muted"> /month, paid by you</span></p>
        <p className="mt-1.5 text-sm font-normal text-muted">No percentage fee. Spender free, seller monthly free.</p>
        <Link className="mt-2 inline-block text-sm font-medium text-pine underline" href="/#pricing">See who pays what →</Link>
      </Card>
    </div>
  );
}
