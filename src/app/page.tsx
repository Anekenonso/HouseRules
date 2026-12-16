import Link from "next/link";
import { Card, DemoBanner, Eyebrow, PrimaryLink } from "@/components/ui";
import { Pricing } from "@/components/pricing";
import { ProofReceipt } from "@/components/proof-receipt";

const ROLES = [
  {
    href: "/payer",
    title: "Payer",
    body: "Set money aside, invite your spender, approve sellers, set the cap. Pause or revoke in one tap; sweep unused money back.",
  },
  {
    href: "/spender",
    title: "Spender",
    body: "See what is left, pick a seller, enter an amount, confirm. No cash to hold, no change to argue over.",
  },
  {
    href: "/seller/claim",
    title: "Seller",
    body: "Payments wait safely for you. Cash out when you choose, with the exact net shown before you confirm.",
  },
] as const;

export default function Home() {
  return (
    <div className="space-y-[14px]">
      <DemoBanner />
      <div>
        <Eyebrow>Family first</Eyebrow>
        <h1 className="mt-1 font-display text-[44px] font-extrabold leading-[1.05] leading-tight">
          Spending power, with <span className="rounded-[0.18em] bg-lime px-[0.14em] text-[#12351f] [box-decoration-break:clone]">house rules</span> built in.
        </h1>
        <p className="mt-3 text-[17px] font-semibold leading-[1.55] text-muted">
          Only approved sellers, under a cap, revocable instantly — and every payment, including the
          refused ones, leaves public proof. No cash, no accusation.
        </p>
      </div>
      <Card className="bg-gradient-to-br from-pine to-pine-dark text-white">
        <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-lime">Balance · you own this money</p>
        <p className="font-display mt-1 text-[44px] font-extrabold leading-[1.05]">₦20,000</p>
        <p className="mt-1 text-sm text-white/85">
          Example set-aside. Your spender can only spend it by your rules — nobody else can move it.
        </p>
        <div className="mt-4 h-3 overflow-hidden rounded-full bg-white/20" aria-hidden="true">
          <div className="cap-fill h-full w-1/4 bg-lime" />
        </div>
        <p className="mt-2 text-sm">₦1,200 of ₦5,000 cap used · <strong>₦3,800 left</strong>. Anything over the cap is refused automatically.</p>
      </Card>
      <PrimaryLink href="/testnet">Open your household</PrimaryLink>
      <Link href="/demo" className="flex min-h-14 items-center justify-center rounded-2xl border-[1.5px] border-line bg-card px-[18px] py-[15px] text-center text-[17px] font-extrabold text-pine-dark transition-colors hover:border-pine">Try the guided example</Link>
      <p className="text-center text-sm">
        <Link href="/enrol" className="font-bold text-pine underline">Set up this phone</Link>
        {" · "}
        <Link href="/about" className="font-bold text-pine underline">About HouseRules</Link>
      </p>
      <div className="grid grid-cols-3 gap-2 text-center text-sm font-bold">
        <Card className="p-3">Approved sellers</Card>
        <Card className="p-3">Rolling cap</Card>
        <Card className="p-3">Instant pause</Card>
      </div>
      <div className="space-y-[14px]">
        <div>
          <Eyebrow>How it works</Eyebrow>
          <h2 className="mt-1 text-2xl font-extrabold">Three people, one set of rules</h2>
        </div>
        {ROLES.map((role) => (
          <Link key={role.href} href={role.href} className="block">
            <Card>
              <h3 className="text-[17px] font-extrabold leading-[1.2] text-pine-dark">{role.title} →</h3>
              <p className="mt-1 text-sm text-muted">{role.body}</p>
            </Card>
          </Link>
        ))}
        <p className="text-sm text-muted">
          Household staff and SME runners follow the same rules after the family launch.{" "}
          <Link className="font-bold text-pine" href="/proof">
            See what proof does and does not show →
          </Link>
        </p>
      </div>
      <Pricing />
      <ProofReceipt />
    </div>
  );
}
