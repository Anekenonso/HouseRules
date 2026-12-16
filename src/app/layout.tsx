import type { Metadata, Viewport } from "next";
import { AppHeader, RouteAwareNav } from "@/components/app-chrome";
import { Bricolage_Grotesque, IBM_Plex_Mono, Manrope } from "next/font/google";
import "./globals.css";
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], weight: ["600", "800"], variable: "--font-bricolage" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-plex-mono" });
const manrope = Manrope({ subsets: ["latin"], weight: ["500", "600", "700", "800"], variable: "--font-manrope" });
export const viewport: Viewport = { themeColor: "#073d2a" };
export const metadata: Metadata = {
  applicationName: "HouseRules",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: ["/icon.svg"],
    apple: [{ url: "/apple-icon", sizes: "180x180", type: "image/png" }],
  },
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
  return (<html lang="en"><body className={`${bricolage.variable} ${manrope.variable} ${plexMono.variable}`}>
    <div className="mx-auto min-h-screen w-full max-w-[402px] px-[18px] pb-28 pt-3 sm:max-w-2xl">
      <AppHeader />
      <main className="mt-4">{children}</main>
      <RouteAwareNav />
    </div>
  </body></html>);
}
