import type { Metadata, Viewport } from "next";
import { AppHeader, RouteAwareNav } from "@/components/app-chrome";
import { Bricolage_Grotesque, IBM_Plex_Mono, Manrope } from "next/font/google";
import "./globals.css";
import { BRAND_MECHANISM, BRAND_TITLE } from "@/lib/brand";
import { NETWORK_LABELS } from "@/lib/network-labels";
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-bricolage" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex-mono" });
const manrope = Manrope({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-manrope" });
export const viewport: Viewport = { themeColor: "#073d2a", colorScheme: "light" };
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
  title: BRAND_TITLE,
  description: `${BRAND_MECHANISM} ${NETWORK_LABELS.metadataSuffix}`,
  openGraph: {
    title: BRAND_TITLE,
    description: BRAND_MECHANISM,
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: BRAND_TITLE,
    description: BRAND_MECHANISM,
  },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body className={`${bricolage.variable} ${manrope.variable} ${plexMono.variable}`}>
    <div className="mx-auto min-h-screen w-full max-w-md px-4 pb-28 pt-4 sm:max-w-3xl sm:px-6">
      <AppHeader />
      <main className="mt-4">{children}</main>
      <RouteAwareNav />
    </div>
  </body></html>);
}
