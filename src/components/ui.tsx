import Link from "next/link";
export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-3xl border border-black/10 bg-white p-5 shadow-sm ${className}`}>{children}</section>;
}
export function DemoBanner() {
  return <p className="rounded-2xl bg-amber-soft px-4 py-3 text-sm font-semibold">Demo / testnet preview \u2014 figures are examples, no real money moved, and no payment hash exists for these screens.</p>;
}
export function PrimaryLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="block rounded-2xl bg-pine px-5 py-4 text-center text-base font-bold text-white">{children}</Link>;
}
export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-pine">{children}</p>;
}
