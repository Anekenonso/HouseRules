"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BottomNav } from "@/components/bottom-nav";
import { HouseRulesLogo } from "@/components/logo";

const NAV = [
  ["Home", "/"],
  ["Household", "/testnet"],
  ["Proof", "/proof"],
  ["Demo", "/demo"],
] as const;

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
        : "Testnet demo · no real money";
  return (
    <header className="flex items-center justify-between gap-3">
      <Link href="/" aria-label="HouseRules home" className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-pine-dark">
        <HouseRulesLogo className="h-9 w-9 shrink-0" />
        <span>HouseRules</span>
      </Link>
      <span className="rounded-full bg-amber-soft px-3 py-1 text-xs font-bold">{badge}</span>
    </header>
  );
}

export function AppNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 border-t border-black/10 bg-cream/95 backdrop-blur">
      <div className="mx-auto grid max-w-md grid-cols-4 sm:max-w-2xl">
        {NAV.map(([label, href]) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`py-3 text-center text-sm font-bold ${
                active ? "text-pine underline decoration-2 underline-offset-4" : "text-pine-dark"
              }`}
            >
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * Real household routes keep the plain Home/Household/Proof/Demo nav from
 * the testnet UX cleanup; demo/product surfaces keep the mockup's five
 * Home/Rules/Pay/Seller/Proof tabs. The header badge is route-aware either way.
 */
export function RouteAwareNav() {
  const pathname = usePathname();
  if (pathname.startsWith("/testnet") || pathname.startsWith("/enrol")) {
    return <AppNav />;
  }
  return <BottomNav />;
}
