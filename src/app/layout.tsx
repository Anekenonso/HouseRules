import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL ?? "https://houserules-pay.vercel.app",
  ),
  title: "HouseRules \u2014 family spending with rules in the account",
  description:
    "HouseRules lets a payer give a family member spending power that can only pay approved sellers, under a cap, revocable instantly — with public proof. #HouseRules #Stellar — testnet demo, no real money.",
  openGraph: {
    title: "HouseRules",
    description:
      "HouseRules lets a payer give a family member spending power that can only pay approved sellers, under a cap, revocable instantly — with public proof for every payment and refusal. #HouseRules #Stellar #FamilyFinance",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "HouseRules — family spending with rules in the account",
    description:
      "Approved sellers only, under a cap, revocable instantly, with public proof. #HouseRules #Stellar",
  },
};
const nav = [["Payer","/payer"],["Spender","/spender"],["Seller","/seller/claim"],["Proof","/proof"],["Testnet","/testnet"],["Enrol","/enrol"]] as const;
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body>
    <div className="mx-auto min-h-screen w-full max-w-md px-4 pb-24 pt-4 sm:max-w-2xl">
      <header className="flex items-center justify-between gap-3">
        <Link href="/" className="text-xl font-extrabold tracking-tight text-pine-dark">HouseRules</Link>
        <span className="rounded-full bg-amber-soft px-3 py-1 text-xs font-bold">Demo · testnet · no real money</span>
      </header>
      <main className="mt-5">{children}</main>
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 border-t border-black/10 bg-cream/95 backdrop-blur">
        <div className="mx-auto grid max-w-md grid-cols-6 sm:max-w-2xl">
          {nav.map(([label, href]) => (<Link key={href} href={href} className="py-3 text-center text-xs font-semibold sm:text-sm text-pine-dark">{label}</Link>))}
        </div>
      </nav>
    </div>
  </body></html>);
}
