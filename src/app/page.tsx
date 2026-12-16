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
    body: "Payments land in a claim balance. Cash out when you choose, with the exact net shown before you confirm.",
  },
] as const;

export default function Home() {
  return (
    <div className="space-y-4">
      <DemoBanner />
      <div>
        <Eyebrow>Family first</Eyebrow>
        <h1 className="mt-1 text-4xl font-extrabold leading-tight">
          Spending power with the rules built into the account.
        </h1>
        <p className="mt-2 text-base text-black/70">
          Only approved sellers, under a cap, revocable instantly — and every payment, including the
          refused ones, leaves public proof. No cash, no accusation.
        </p>
      </div>
      <PrimaryLink href="/testnet">Open the real testnet household</PrimaryLink>
      <Link href="/demo" className="block rounded-2xl border-2 border-pine bg-white px-5 py-4 text-center text-base font-bold text-pine-dark">Start the guided judge demo</Link>
      <Link href="/enrol" className="block rounded-2xl border-2 border-pine bg-white px-5 py-4 text-center text-base font-bold text-pine-dark">
        Enrol this phone — passkey / PIN test
      </Link>
      <div className="grid grid-cols-3 gap-2 text-center text-sm font-bold">
        <Card className="p-3">Approved sellers</Card>
        <Card className="p-3">Rolling cap</Card>
        <Card className="p-3">Instant pause</Card>
      </div>
      <div className="space-y-3">
        <div>
          <Eyebrow>How it works</Eyebrow>
          <h2 className="mt-1 text-2xl font-extrabold">Three people, one set of rules</h2>
        </div>
        {ROLES.map((role) => (
          <Link key={role.href} href={role.href} className="block">
            <Card>
              <h3 className="text-lg font-bold text-pine-dark">{role.title} →</h3>
              <p className="mt-1 text-sm text-black/70">{role.body}</p>
            </Card>
          </Link>
        ))}
        <p className="text-sm text-black/60">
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
