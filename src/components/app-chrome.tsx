"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BottomNav } from "@/components/bottom-nav";
import { HouseRulesLogo } from "@/components/logo";

export function AppHeader() {
  const pathname = usePathname();
  // Honest labels only where they are true: testnet/enrol/proof are
  // the test preview; payer/spender/seller/demo are example surfaces.
  // The homepage and About are the real product — no dummy badge.
  const badge =
    pathname.startsWith("/testnet") || pathname.startsWith("/household") || pathname.startsWith("/enrol") || pathname.startsWith("/proof")
      ? "Test preview · no real money"
      : pathname === "/" || pathname.startsWith("/about")
        ? null
        : "Example · no real money";
  return (
    <header className="flex items-center justify-between gap-3">
      <Link href="/" aria-label="HouseRules home" className="flex items-center gap-2 text-lg font-semibold text-pine-dark">
        <HouseRulesLogo className="h-8 w-8 shrink-0" />
        <span>House<span className="text-pine-dark">Rules</span></span>
      </Link>
      {badge ? (
        <span className="shrink-0 whitespace-nowrap rounded-md bg-mint px-2.5 py-1 text-xs font-semibold text-pine-dark">{badge}</span>
      ) : null}
    </header>
  );
}

/**
 * One five-tab nav everywhere (Home/Rules/Pay/Seller/Proof); the
 * household routes anchor the same tabs into their sections.
 * The header badge stays route-aware.
 */
export function RouteAwareNav() {
  return <BottomNav />;
}
