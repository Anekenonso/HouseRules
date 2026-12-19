import Link from "next/link";
import { Card, Eyebrow, PrimaryLink } from "@/components/ui";
import { Pricing } from "@/components/pricing";
import { ProofReceipt } from "@/components/proof-receipt";
import { BRAND_LINE, BRAND_MECHANISM } from "@/lib/brand";
import { NETWORK_LABELS } from "@/lib/network-labels";

const ROLES = [
  {
    title: "Payer",
    body: "Set money aside, invite your spender, approve sellers, set the cap. Pause or revoke in one tap; sweep unused money back.",
  },
  {
    title: "Spender",
    body: "See what is left, pick a seller, enter an amount, confirm. No cash to hold, no change to argue over.",
  },
  {
    title: "Seller",
    body: "Payments wait safely for you. Cash out when you choose, with the exact net you receive shown before you confirm.",
  },
] as const;

const RULES = ["Approved sellers only", "A cap you set", "Pause or revoke instantly"] as const;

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
            <PrimaryLink href="/testnet">Open your household</PrimaryLink>
            <Link href="/demo" className="flex min-h-12 items-center justify-center rounded-xl border-2 border-pine-dark bg-white px-5 py-3 text-center text-base font-bold text-ink transition-colors hover:border-pine">Try the guided example</Link>
          </div>
          <p className="mt-3 text-sm text-muted">
            <Link href="/enrol" className="font-medium text-pine-dark underline">Set up this phone</Link>
            {" · "}
            <Link href="/about" className="font-medium text-pine-dark underline">About HouseRules</Link>
          </p>
          <p className="mt-3 text-sm font-semibold text-pine-dark">{NETWORK_LABELS.badge}</p>
        </div>
        <Card className="bg-pine-dark text-white">
          <p className="text-xs font-bold text-lime">Your house money · you own it</p>
          <p className="mt-2 font-display text-3xl font-semibold leading-tight">
            Spending power, with limits built in
          </p>
          <ul className="mt-3 space-y-2 text-base font-semibold">
            {RULES.map((rule) => (
              <li key={rule} className="flex items-center gap-2">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-lime" />
                {rule}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm font-normal text-[#e6f4ea]">
            Your spender can only spend by your rules — nobody else can move
            the money, and anything outside the rules is refused automatically.
          </p>
        </Card>
      </div>
      <div className="space-y-4">
        <div>
          <Eyebrow>How it works</Eyebrow>
          <h2 className="mt-1 text-2xl font-semibold">Three people, one set of rules</h2>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {ROLES.map((role) => (
            <Card key={role.title} className="h-full">
              <h3 className="text-base font-semibold text-pine-dark">{role.title}</h3>
              <p className="mt-1.5 text-sm font-normal text-muted">{role.body}</p>
            </Card>
          ))}
        </div>
        <p className="text-sm font-normal text-muted">
          Family first. Household staff and SME runners follow the same rules
          after the family launch. {NETWORK_LABELS.sellerMoneyHonesty}{" "}
          <Link className="font-medium text-pine-dark underline" href="/proof">
            See what proof does and does not show →
          </Link>
        </p>
      </div>
      <Pricing />
      <ProofReceipt />
    </div>
  );
}
