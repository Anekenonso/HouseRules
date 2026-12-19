import type { Metadata } from "next";
import Link from "next/link";
import { Card, Eyebrow, PrimaryLink } from "@/components/ui";

import { BRAND_LINE, BRAND_MECHANISM, BRAND_TITLE } from "@/lib/brand";

const PITCH = BRAND_MECHANISM;

export const metadata: Metadata = {
  title: `About ${BRAND_TITLE}`,
  description: `${PITCH} Test preview; no real money.`,
  openGraph: {
    title: BRAND_TITLE,
    description: PITCH,
    type: "website",
    url: "https://houserules-pay.vercel.app/about",
  },
  twitter: {
    card: "summary_large_image",
    title: BRAND_TITLE,
    description: PITCH,
  },
};

const FIRST_SCREEN = [
  {
    title: "What",
    body: "Delegated household spending with approved sellers, a cap, and instant pause or revoke enforced by the account itself.",
  },
  {
    title: "Who",
    body: "A payer abroad or across town, a trusted family spender at home, and the sellers they already use. Family first; household staff and SME runners follow.",
  },
  {
    title: "How",
    body: "The payer sets the rules once. The spender pays within them. Approved and submitted refused payments leave proof both sides can check.",
  },
] as const;

const RULES = [
  {
    title: "Only approved sellers",
    body: "The payer names who can be paid. A payment to anyone else is refused by the account itself, not by an app check that can be bypassed.",
  },
  {
    title: "Under a cap",
    body: "The payer sets how much can be spent in a period. Over-cap payments are refused the same way, with balances unchanged.",
  },
  {
    title: "Pause or revoke instantly",
    body: "One tap pauses a spender; revoking removes their spending rule entirely. Unused money stays the payer's and can be swept back.",
  },
  {
    title: "Same record, both sides",
    body: "Payer and spender see the same payments and refusals. The spender never holds cash, and nobody has to argue over change or receipts.",
  },
] as const;

const ROADMAP = [
  "Done: test preview — approved payments go through; unapproved, over-cap, paused and revoked payments are refused with public receipts saved.",
  "Done: payer, spender, seller and receipt screens, with the live test address fixed before phone setup.",
  "Next: more real-phone checks, confirmed testers, and a live seller cash-out check before any bank-payout claim.",
  "Then: tester proof with repeat payments, guided example and proof bundle.",
  "Phase two: informal-seller partner payout, then household staff and SME runner plans on the same household account.",
] as const;

export default function AboutPage() {
  return (
    <div className="space-y-6">
      <div>
        <Eyebrow>About HouseRules</Eyebrow>
        <h1 className="mt-1.5 font-display text-4xl font-semibold leading-[1.06]">{BRAND_LINE}</h1>
        <p className="mt-3 text-lg font-medium leading-relaxed text-pine-dark">{PITCH}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {FIRST_SCREEN.map((item) => (
            <Card key={item.title}>
              <h2 className="text-base font-semibold text-pine-dark">{item.title}</h2>
              <p className="mt-1.5 text-sm font-normal text-muted">{item.body}</p>
            </Card>
          ))}
        </div>
        <p className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium text-pine-dark">
          <Link href="/" className="underline">Live app →</Link>
          <Link href="/testnet" className="underline">Open your household →</Link>
          <Link href="/proof" className="underline">Proof board →</Link>
        </p>
        <p className="mt-2 text-base text-muted">
          HouseRules moves the agreement into the account itself. The payer sets approved sellers
          and a cap once; a family member spends within those rules; both sides see the same
          record. Family first — household staff and SME runners follow on the same household account.
        </p>
      </div>

      <PrimaryLink href="/testnet">Open your household</PrimaryLink>

      <div className="space-y-4">
        <div>
          <Eyebrow>The rules</Eyebrow>
          <h2 className="mt-1 text-2xl font-semibold">Spending power, with limits built in</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {RULES.map((rule) => (
            <Card key={rule.title}>
              <h3 className="text-base font-semibold text-pine-dark">{rule.title}</h3>
              <p className="mt-1.5 text-sm font-normal text-muted">{rule.body}</p>
            </Card>
          ))}
        </div>
        <p className="text-sm font-normal text-muted">
          Refused payments that are submitted leave a public receipt: balances
          unchanged. Example refusals have no public receipt and are marked as examples.{" "}
          <Link className="font-medium text-pine-dark underline" href="/proof">
            See the proof board →
          </Link>
        </p>
      </div>

      <Card>
        <Eyebrow>Honest status</Eyebrow>
        <h2 className="mt-1 text-xl font-semibold">Test preview today, plainly marked</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
          <li>This is a test preview. No real money has moved through the live app.</li>
          <li>
            Money waiting for a seller is in test dollars — not naira in a bank
            or OPay account. Partner bank payout is pending and is not live.
          </li>
          <li>
            Cash-out figures shown are examples until a live exit check proves a real quote.
          </li>
          <li>
            More real-phone checks, tester results, and willingness to pay are still to be proven
            until the gate closes.
          </li>
        </ul>
      </Card>

      <div className="space-y-4">
        <div>
          <Eyebrow>Roadmap</Eyebrow>
          <h2 className="mt-1 text-2xl font-semibold">Where this goes next</h2>
        </div>
        <Card>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted">
            {ROADMAP.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </Card>
        <p className="text-sm text-muted">
          Built on Stellar: a payer-owned account, a spender who can only pay within the rules, an
          approved-seller list and a spending cap enforced by the account itself. The custom rule
          is unaudited; that limit is stated wherever the product is described.
        </p>
      </div>
    </div>
  );
}
