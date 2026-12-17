"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BottomNav } from "@/components/bottom-nav";
import { HouseRulesLogo } from "@/components/logo";

export function AppHeader() {
  const pathname = usePathname();
  const badge =
    pathname.startsWith("/testnet") || pathname.startsWith("/enrol")
      ? "Testnet · no real money"
      : pathname.startsWith("/demo") ||
          pathname.startsWith("/payer") ||
          pathname.startsWith("/spender") ||
          pathname.startsWith("/seller")
        ? "Demo · no real money"
        : "Testnet · no real money";
  return (
    <header className="flex items-center justify-between gap-3">
      <Link href="/" aria-label="HouseRules home" className="flex items-center gap-2 text-lg font-semibold text-pine-dark">
        <HouseRulesLogo className="h-8 w-8 shrink-0" />
        <span>House<span className="text-pine">Rules</span></span>
      </Link>
      <span className="shrink-0 whitespace-nowrap rounded-md bg-amber-soft px-2.5 py-1 text-xs font-medium text-[#8a5a00]">{badge}</span>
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
