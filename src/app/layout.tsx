import type { Metadata } from "next";
import Link from "next/link";
import { BottomNav } from "@/components/bottom-nav";
import { Bricolage_Grotesque, Manrope } from "next/font/google";
import "./globals.css";
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], weight: ["600", "800"], variable: "--font-bricolage" });
const manrope = Manrope({ subsets: ["latin"], weight: ["500", "600", "700", "800"], variable: "--font-manrope" });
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
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body className={`${bricolage.variable} ${manrope.variable}`}>
    <div className="mx-auto min-h-screen w-full max-w-md px-4 pb-24 pt-4 sm:max-w-2xl">
      <header className="flex items-center justify-between gap-3">
        <Link href="/" className="text-xl font-extrabold tracking-tight text-pine-dark">HouseRules</Link>
        <span className="rounded-full bg-amber-soft px-3 py-1 text-xs font-bold">Demo · testnet · no real money</span>
      </header>
      <main className="mt-5">{children}</main>
      <BottomNav />
    </div>
  </body></html>);
}
