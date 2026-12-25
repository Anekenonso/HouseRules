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
  href: string;
  cta: string;
}

const STEPS: Step[] = [
  { title: "Payer sets the rules", do: "Check the set-aside and cap, then add a seller — new sellers wait 24 hours.", href: "/payer", cta: "Open payer home" },
  { title: "Spender pays an approved seller", do: "Pay Adaeze Fabrics ₦2,450: pick seller, amount, confirm.", href: "/spender/pay", cta: "Open spender pay" },
  { title: "Unapproved seller is refused", do: "Try paying the Unlisted seller any amount.", href: "/spender/pay", cta: "Try the refusal" },
  { title: "Over-cap payment is refused", do: "Pay an approved seller more than the left-to-spend figure.", href: "/spender/pay", cta: "Try over-cap" },
  { title: "Pause bites immediately", do: "Pause as payer, then try any spender payment.", href: "/payer", cta: "Pause as payer" },
  { title: "Seller cash-out, amount first", do: "See the example amount received before confirming — payout is not live yet.", href: "/seller/exit", cta: "Open seller cash-out" },
  { title: "Proof, with its limits stated", do: "Real saved receipts first; a receipt never proves naira landed in a bank.", href: "/proof", cta: "Open proof page" },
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
        <h2 className="mt-1 text-2xl font-semibold">Seven steps, one shared example</h2>
        <p className="mt-1 text-sm font-normal text-[#e6f4ea]">
          Each step carries over — pause as payer and the spender is refused. Example actions have no public receipt; saved receipts are in step 7.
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
            Reset example
          </Button>
        </div>
        {resetNote && (
          <p role="status" className="mt-2 text-sm text-[#e6f4ea]">
            Example reset: ₦45,000 set aside, ₦15,000 rolling cap, ₦6,200 spent.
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
                {step.do}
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
        <h2 className="text-base font-semibold">What this example does not claim</h2>
        <p className="mt-1 text-sm text-muted">
          No real money, no bank/OPay payout, no tester rows, and no willingness-to-pay claim.
          Pricing is a payer subscription — ₦1,500/month family, ₦5,000/month business — with no
          percentage fee; the seller bears only their own cash-out cost, shown before they confirm.
        </p>
      </Card>
    </div>
  );
}
