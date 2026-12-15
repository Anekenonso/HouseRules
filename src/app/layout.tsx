import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
export const metadata: Metadata = {
  title: "HouseRules \u2014 family spending with rules in the account",
  description:
    "Approved sellers, a cap, instant pause, public proof. Stellar testnet demo; no real money; simulated refusals have no hash.",
  openGraph: {
    title: "HouseRules",
    description:
      "Family spending with the rules in the account: only approved sellers, under a cap, revocable instantly, with public proof. Testnet demo, no real money.",
    type: "website",
  },
  twitter: { card: "summary_large_image", title: "HouseRules" },
};
const nav = [["Payer","/payer"],["Spender","/spender"],["Seller","/seller/claim"],["Proof","/proof"],["Demo","/demo"]] as const;
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body>
    <div className="mx-auto min-h-screen w-full max-w-md px-4 pb-24 pt-4 sm:max-w-2xl">
      <header className="flex items-center justify-between gap-3">
        <Link href="/" className="text-xl font-extrabold tracking-tight text-pine-dark">HouseRules</Link>
        <span className="rounded-full bg-amber-soft px-3 py-1 text-xs font-bold">Demo \u00b7 testnet \u00b7 no real money</span>
      </header>
      <main className="mt-5">{children}</main>
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 border-t border-black/10 bg-cream/95 backdrop-blur">
        <div className="mx-auto grid max-w-md grid-cols-5 sm:max-w-2xl">
          {nav.map(([label, href]) => (<Link key={href} href={href} className="py-3 text-center text-sm font-semibold text-pine-dark">{label}</Link>))}
        </div>
      </nav>
    </div>
  </body></html>);
}
