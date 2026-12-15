import { DemoBanner, PrimaryLink, Card, Eyebrow } from "@/components/ui";
import { Pricing } from "@/components/pricing";
import { ProofReceipt } from "@/components/proof-receipt";
export default function Home() { return (<div className="space-y-4">
  <DemoBanner />
  <div><Eyebrow>Family first</Eyebrow><h1 className="mt-1 text-4xl font-extrabold leading-tight">Spending power with the rules built into the account.</h1>
  <p className="mt-2 text-base text-black/70">Only approved sellers, under a cap, revocable instantly \u2014 and every payment, including the refused ones, leaves public proof. No cash, no accusation.</p></div>
  <PrimaryLink href="/spender/pay">Try the spender demo</PrimaryLink>
  <div className="grid grid-cols-3 gap-2 text-center text-sm font-bold">
    <Card className="p-3">Approved sellers</Card><Card className="p-3">Rolling cap</Card><Card className="p-3">Instant pause</Card>
  </div>
  <Pricing /><ProofReceipt />
</div>); }
