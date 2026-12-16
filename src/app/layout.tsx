import type { Metadata } from "next";
import { AppHeader, AppNav } from "@/components/app-chrome";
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
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body>
    <div className="mx-auto min-h-screen w-full max-w-md px-4 pb-24 pt-4 sm:max-w-2xl">
      <AppHeader />
      <main className="mt-5">{children}</main>
      <AppNav />
    </div>
      </nav>
    </div>
  </body></html>);
}
