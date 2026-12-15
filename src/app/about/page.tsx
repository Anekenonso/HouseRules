import type { Metadata } from "next";
import Link from "next/link";
import { Pricing } from "@/components/pricing";
import { ProofReceipt } from "@/components/proof-receipt";
import { Card, DemoBanner, Eyebrow, PrimaryLink } from "@/components/ui";

const PITCH =
  "HouseRules lets a payer give a family member spending power that can only pay approved sellers, under a cap, revocable instantly — with public proof for every payment and refusal.";

export const metadata: Metadata = {
  title: "About HouseRules — family spending with rules in the account",
  description: `${PITCH} #HouseRules #Stellar — Stellar testnet demo; no real money.`,
  openGraph: {
    title: "HouseRules — no cash, no accusation",
    description: `${PITCH} #HouseRules #Stellar #FamilyFinance`,
    type: "website",
    url: "https://houserules-pay.vercel.app/about",
  },
  twitter: {
    card: "summary_large_image",
    title: "HouseRules — family spending with rules in the account",
    description: `${PITCH} #HouseRules #Stellar`,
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
  "Done: testnet spike — approved payment succeeds; unapproved, over-cap, paused and revoked payments are refused on-chain with hashes archived.",
  "Done: core payer / spender / seller / proof surfaces, fee-only relayer, deployment readiness, live testnet origin frozen.",
  "Next gate: real-phone passkey proof, tester roster, and a live exact-net seller exit rehearsal before any bank-payout claim.",
  "Then: tester proof with repeat payments, judge demo and proof bundle.",
  "Phase two: informal-seller partner payout, then household staff and SME runner plans on the same ruled account.",
] as const;

export default function AboutPage() {
  return (
    <div className="space-y-4">
      <DemoBanner />
      <div>
        <Eyebrow>About HouseRules</Eyebrow>
        <h1 className="mt-1 text-4xl font-extrabold leading-tight">No cash, no accusation.</h1>
        <p className="mt-3 text-lg font-semibold leading-relaxed text-pine-dark">{PITCH}</p>
        <p className="mt-2 text-sm font-bold text-pine">#HouseRules #Stellar #FamilyFinance</p>
        <div className="mt-4 space-y-3">
          {FIRST_SCREEN.map((item) => (
            <Card key={item.title}>
              <h2 className="text-base font-extrabold text-pine-dark">{item.title}</h2>
              <p className="mt-1 text-sm text-black/70">{item.body}</p>
            </Card>
          ))}
        </div>
        <p className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm font-bold text-pine">
          <Link href="/">Live app →</Link>
          <Link href="/demo">Guided demo →</Link>
          <Link href="/proof">Proof board →</Link>
        </p>
        <p className="mt-2 text-base text-black/70">
          When someone pays for the household from abroad or across town, money usually travels as
          cash or an unrestricted transfer. The payer cannot say &ldquo;this is for food from these
          sellers, up to this amount today&rdquo; without trusting blindly or interrogating
          receipts afterwards — and the spender carries both the cash and the suspicion.
        </p>
        <p className="mt-2 text-base text-black/70">
          HouseRules moves the agreement into the account itself. The payer sets approved sellers
          and a cap once; a family member spends within those rules; both sides see the same
          record. Family first — household staff and SME runners follow on the same ruled account.
        </p>
      </div>

      <PrimaryLink href="/demo">Start the guided judge demo</PrimaryLink>

      <div className="space-y-3">
        <div>
          <Eyebrow>The rules</Eyebrow>
          <h2 className="mt-1 text-2xl font-extrabold">Spending power, with limits built in</h2>
        </div>
        {RULES.map((rule) => (
          <Card key={rule.title}>
            <h3 className="text-lg font-bold text-pine-dark">{rule.title}</h3>
            <p className="mt-1 text-sm text-black/70">{rule.body}</p>
          </Card>
        ))}
        <p className="text-sm text-black/60">
          Refused payments that are submitted on-chain leave a public hash: fee charged, balances
          unchanged. Simulated refusals in this demo have no hash and are labelled as such.{" "}
          <Link className="font-bold text-pine" href="/proof">
            See the proof board →
          </Link>
        </p>
      </div>

      <ProofReceipt />

      <Card>
        <Eyebrow>Honest status</Eyebrow>
        <h2 className="mt-1 text-xl font-extrabold">Testnet today, claims labelled</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-black/70">
          <li>This is a Stellar testnet demo. No real money has moved through the live app.</li>
          <li>
            A seller claim balance is dollars in her on-chain claim address — not naira in a bank
            or OPay account. Partner bank payout is pending and is not live.
          </li>
          <li>
            Exact-net cash-out figures in the demo are examples until a live exit rehearsal proves
            a real quote.
          </li>
          <li>
            Real-phone passkey enrolment, tester proof, and willingness to pay are UNVERIFIED
            until the gate closes.
          </li>
        </ul>
      </Card>

      <Pricing />

      <div className="space-y-3">
        <div>
          <Eyebrow>Roadmap</Eyebrow>
          <h2 className="mt-1 text-2xl font-extrabold">Where this goes next</h2>
        </div>
        <Card>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-black/70">
            {ROADMAP.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </Card>
        <p className="text-sm text-black/60">
          Built on Stellar smart accounts: a payer-owned account, a spender delegate, an
          approved-seller policy and a spending-limit policy enforced on-chain. The custom policy
          is unaudited; that limit is stated wherever the product is described.
        </p>
      </div>
    </div>
  );
}
