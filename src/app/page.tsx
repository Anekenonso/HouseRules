import Link from "next/link";
import { Card, DemoBanner, Eyebrow, PrimaryLink } from "@/components/ui";
import { Pricing } from "@/components/pricing";
import { DEMO } from "@/lib/demo-data";
import { formatNaira } from "@/lib/money/format";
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
    body: "Payments wait safely for you. Cash out when you choose, with the amount you receive shown before you confirm.",
  },
] as const;

export default function Home() {
  return (
    <div className="space-y-6">
      <DemoBanner />
      <div className="grid gap-6 md:grid-cols-[1.15fr_1fr] md:items-center">
        <div>
          <Eyebrow>Family first</Eyebrow>
          <h1 className="mt-1.5 font-display text-4xl font-semibold leading-[1.06] sm:text-5xl">
            Spending power, with house rules built in
          </h1>
          <p className="mt-3 text-base font-normal leading-relaxed text-muted">
            Only approved sellers, under a cap, revocable instantly — and every payment, including the
            refused ones, leaves public proof. No cash, no accusation.
          </p>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
            <PrimaryLink href="/testnet">Open your household</PrimaryLink>
            <Link href="/demo" className="flex min-h-12 items-center justify-center rounded-xl border border-line bg-card px-5 py-3 text-center text-base font-semibold text-pine-dark transition-colors hover:border-pine">Try the guided example</Link>
          </div>
          <p className="mt-3 text-sm text-muted">
            <Link href="/enrol" className="font-medium text-pine underline">Set up this phone</Link>
            {" · "}
            <Link href="/about" className="font-medium text-pine underline">About HouseRules</Link>
          </p>
        </div>
        <Card className="bg-pine-dark text-white">
          <p className="text-xs font-medium text-lime">Balance · you own this money</p>
          <p className="mt-1.5 font-display text-4xl font-semibold leading-none tabular-nums">{formatNaira(DEMO.payer.balanceKobo)}</p>
          <p className="mt-2 text-sm font-normal text-white/85">
            Example set-aside. Your spender can only spend it by your rules — nobody else can move it.
          </p>
          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-white/20" aria-hidden="true">
            <div className="cap-fill h-full w-full bg-lime" style={{ transform: `scaleX(${DEMO.payer.spentKobo / DEMO.payer.capKobo})` }} />
          </div>
          <p className="mt-2 text-sm font-normal tabular-nums">{formatNaira(DEMO.payer.spentKobo)} of {formatNaira(DEMO.payer.capKobo)} cap used · <strong className="font-semibold">{formatNaira(DEMO.payer.capKobo - DEMO.payer.spentKobo)} left</strong>. Anything over the cap is refused automatically.</p>
        </Card>
      </div>
      <div className="grid grid-cols-3 gap-3 text-center text-sm font-medium">
        <Card className="p-3">Approved sellers</Card>
        <Card className="p-3">Rolling cap</Card>
        <Card className="p-3">Instant pause</Card>
      </div>
      <div className="space-y-4">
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
      <ProofReceipt />
    </div>
  );
}
