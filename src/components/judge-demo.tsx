"use client";
/**
 * Guided judge demo: a step-by-step walkthrough across the surfaces.
 * Steps link into the live demo screens (shared state, so each action
 * carries to the next surface); the judge marks steps done as they go.
 * Everything here is simulated and hashless except the archived
 * testnet evidence on the proof page, which the final step points to.
 */
import { useState } from "react";
import Link from "next/link";
import { useDemo } from "./demo-state";
import { Badge, Button, Card, Eyebrow } from "./ui";

interface Step {
  title: string;
  do: string;
  expect: string;
  href: string;
  cta: string;
}

const STEPS: Step[] = [
  {
    title: "Payer sets the rules",
    do: "Open payer home: check the set-aside balance and rolling cap, fund with the demo quote, then open Set rules and add a seller — notice the 24-hour wait and ₦1,000 first-payment cap.",
    expect: "New seller waits 24 hours; the feed records each example action without a public receipt.",
    href: "/payer",
    cta: "Open payer home",
  },
  {
    title: "Spender pays an approved seller",
    do: "As the spender, pay Adaeze Fabrics ₦2,450 (pick → amount → confirm).",
    expect: "Approved in the demo; left-to-spend drops, the payer feed and seller money grow. Example only — no public receipt.",
    href: "/spender/pay",
    cta: "Open spender pay",
  },
  {
    title: "Unapproved seller is refused",
    do: "Try paying the Unlisted seller any amount.",
    expect: "Refused: seller not approved, balances unchanged, example refusal with no public receipt.",
    href: "/spender/pay",
    cta: "Try the refusal",
  },
  {
    title: "Over-cap payment is refused",
    do: "Pay an approved seller more than the “left to spend now” figure.",
    expect: "Refused: over the spending cap. The rolling cap, not a person, said no.",
    href: "/spender/pay",
    cta: "Try over-cap",
  },
  {
    title: "Pause bites immediately",
    do: "As payer, tap Pause now, then try any spender payment. Resume and pay again; also try Revoke, then create a fresh permission.",
    expect: "Paused/revoked payments are refused; resume restores spending with cap history intact.",
    href: "/payer",
    cta: "Pause as payer",
  },
  {
    title: "Seller sees exact net before exit",
    do: "Open the seller money screen, then cash out: balance, the seller's own fee, and the exact amount received are shown before confirm.",
    expect: "Exact net up front; confirming records a demo exit only — partner payout is not live and no naira landed.",
    href: "/seller/exit",
    cta: "Open seller exit",
  },
  {
    title: "Proof, with its limits stated",
    do: "Open the proof page: compare these example rows with saved test receipts anyone can check.",
    expect: "Approved testnet payment succeeded; unapproved and over-cap submissions failed with balances unchanged. A receipt never proves naira landed in a bank.",
    href: "/proof",
    cta: "Open proof page",
  },
];

export function JudgeDemo() {
  const { dispatch } = useDemo();
  const [done, setDone] = useState<boolean[]>(() => STEPS.map(() => false));
  const [resetNote, setResetNote] = useState(false);
  const doneCount = done.filter(Boolean).length;

  return (
    <div className="space-y-4">
      <Card className="bg-pine-dark text-white">
        <Eyebrow className="text-mint">Guided example</Eyebrow>
        <h2 className="mt-1 text-2xl font-semibold">Seven steps, one shared demo</h2>
        <p className="mt-1 text-sm font-normal text-white/80">
          Each step happens on the real demo screens and carries over — pause as payer and the
          spender is refused. Example payments and refusals have no public receipt; the only saved receipts are
          the saved test receipts in step 7.
        </p>
        <p className="mt-3 text-sm font-medium tabular-nums" aria-live="polite">
          {doneCount} of {STEPS.length} steps done
        </p>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/20" aria-hidden="true">
          <div className="cap-fill h-full w-full bg-lime" style={{ transform: `scaleX(${doneCount / STEPS.length})` }} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              dispatch({ type: "reset" });
              setDone(STEPS.map(() => false));
              setResetNote(true);
            }}
          >
            Reset demo state
          </Button>
        </div>
        {resetNote && (
          <p role="status" className="mt-2 text-sm text-white/80">
            Demo reset to the seeded family: ₦45,000 set aside, ₦15,000 rolling cap, ₦6,200 spent.
          </p>
        )}
      </Card>

      <ol className="space-y-4">
        {STEPS.map((step, i) => (
          <li key={step.title}>
            <Card className={done[i] ? "border-pine" : ""}>
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold">
                  {i + 1}. {step.title}
                </h3>
                <Badge tone={done[i] ? "mint" : "neutral"}>{done[i] ? "done" : "to do"}</Badge>
              </div>
              <p className="mt-1 text-sm text-muted">
                <strong>Do:</strong> {step.do}
              </p>
              <p className="mt-1 text-sm text-muted">
                <strong>Expect:</strong> {step.expect}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  href={step.href}
                  className="rounded-xl bg-pine px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-pine-dark"
                >
                  {step.cta} →
                </Link>
                <Button
                  variant="ghost"
                  onClick={() => setDone((d) => d.map((v, j) => (j === i ? !v : v)))}
                >
                  {done[i] ? "Mark not done" : "Mark done"}
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ol>

      <Card>
        <h2 className="text-base font-semibold">What this demo does not claim</h2>
        <p className="mt-1 text-sm text-muted">
          No real money, no bank/OPay payout, no tester rows, and no willingness-to-pay claim.
          Pricing is a payer subscription — ₦1,500/month family, ₦5,000/month business — with no
          percentage fee; the seller bears only her own cash-out cost, shown exact before she
          confirms.
        </p>
      </Card>
    </div>
  );
}
