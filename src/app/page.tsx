import Link from "next/link";
import { Card, Eyebrow, PrimaryLink } from "@/components/ui";
import { Pricing } from "@/components/pricing";
import { BRAND_LINE, BRAND_MECHANISM } from "@/lib/brand";

const ROLES = [
  {
    href: "/household#payer-controls",
    title: "Payer",
    body: "Set money aside, invite your spender, approve sellers, set the cap. Pause or revoke in one tap; sweep unused money back.",
  },
  {
    href: "/household#pay-approved-seller",
    title: "Spender",
    body: "See what is left, pick a seller, enter an amount, confirm. No cash to hold, no change to argue over.",
  },
  {
    href: "/household#seller-claim",
    title: "Seller",
    body: "Payments wait safely for you. Cash out when you choose, with the amount you receive shown before you confirm.",
  },
] as const;

const RULES = [
  {
    title: "Only approved sellers",
    body: "Money can only go to sellers the payer approved. Anyone else is refused automatically.",
  },
  {
    title: "A cap that holds",
    body: "Spending stops at the limit the payer set. Over the cap is refused, balances unchanged.",
  },
  {
    title: "Pause or revoke instantly",
    body: "One tap stops all spending. Unused money stays the payer's and sweeps back.",
  },
] as const;

export default function Home() {
  return (
    <div className="space-y-6">
      <div className="grid gap-6 md:grid-cols-[1.15fr_1fr] md:items-center">
        <div>
          <Eyebrow>HouseRules · family first</Eyebrow>
          <h1 className="mt-1.5 font-display text-4xl font-semibold leading-[1.06] sm:text-5xl">
            {BRAND_LINE}
          </h1>
          <p className="mt-3 text-base font-normal leading-relaxed text-muted">
            {BRAND_MECHANISM}
          </p>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
            <PrimaryLink href="/household">Open your household</PrimaryLink>
            <Link href="#how-it-works" className="flex min-h-12 items-center justify-center rounded-xl border border-line bg-card px-5 py-3 text-center text-base font-semibold text-pine-dark transition-colors hover:border-pine">See how it works</Link>
          </div>
          <p className="mt-3 text-sm text-muted">
            <Link href="/enrol" className="font-medium text-pine underline">Set up this phone</Link>
            {" · "}
            <Link href="/about" className="font-medium text-pine underline">About HouseRules</Link>
            {" · "}
            <Link href="/proof" className="font-medium text-pine underline">Public proof</Link>
          </p>
        </div>
        <Card className="bg-pine-dark text-white">
          <p className="text-xs font-semibold text-lime">Your money, your rules</p>
          <p className="mt-1.5 font-display text-3xl font-semibold leading-tight">
            Spending power with the rules built in
          </p>
          <ul className="mt-4 space-y-3 text-sm font-normal">
            {RULES.map((rule) => (
              <li key={rule.title}>
                <strong className="font-semibold">{rule.title}.</strong>{" "}
                <span className="text-mint">{rule.body}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm font-normal text-mint">
            Every payment and every refusal leaves public proof anyone can check.
          </p>
        </Card>
      </div>
      <div id="how-it-works" className="scroll-mt-4 space-y-4">
        <div>
          <Eyebrow>How it works</Eyebrow>
          <h2 className="mt-1 text-2xl font-semibold">Three people, one set of rules</h2>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {ROLES.map((role) => (
            <Link key={role.href} href={role.href} className="block">
              <Card className="h-full transition-colors hover:border-pine/50">
                <h3 className="text-base font-semibold text-pine-dark">{role.title} →</h3>
                <p className="mt-1.5 text-sm font-normal text-muted">{role.body}</p>
              </Card>
            </Link>
          ))}
        </div>
        <p className="text-sm font-normal text-muted">
          Household staff and SME runners follow the same rules after the family launch.{" "}
          <Link className="font-medium text-pine underline" href="/proof">
            See what proof does and does not show →
          </Link>
        </p>
      </div>
      <Pricing />
      <Card>
        <Eyebrow>Public proof</Eyebrow>
        <h2 className="mt-1 text-2xl font-semibold">Receipts anyone can check</h2>
        <div className="mt-4 grid gap-3 text-sm font-normal sm:grid-cols-2">
          <div className="rounded-xl border border-pine/40 bg-card p-4">
            <h3 className="font-semibold">What a receipt proves</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              <li>Money moved, or a submitted payment was refused</li>
              <li>The account rules were enforced</li>
              <li>Amount and destination</li>
            </ul>
          </div>
          <div className="rounded-xl border border-clay/40 bg-card p-4">
            <h3 className="font-semibold">What it does not prove</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              <li>Naira landed in a bank / OPay account</li>
              <li>Goods changed hands</li>
              <li>Distinct real people, or willingness to pay</li>
            </ul>
          </div>
        </div>
        <p className="mt-3 text-sm font-normal text-muted">
          A recorded refusal is a real submitted payment the rules refused — balances unchanged, receipt public.{" "}
          <Link className="font-medium text-pine underline" href="/proof">
            Open the proof page →
          </Link>
        </p>
      </Card>
    </div>
  );
}
