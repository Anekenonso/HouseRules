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
        : "Testnet · no real money";
  return (
    <header className="flex items-center justify-between gap-3">
      <Link href="/" aria-label="HouseRules home" className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-pine-dark">
        <HouseRulesLogo className="h-9 w-9 shrink-0" />
        <span>House<span className="text-pine">Rules</span></span>
      </Link>
      <span className="shrink-0 whitespace-nowrap rounded-full bg-amber-soft px-2.5 py-[5px] text-[10.5px] font-extrabold uppercase tracking-[0.06em] text-[#8a5a00]">{badge}</span>
    </header>
  );
}

export function AppNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 border-t-[1.5px] border-line bg-card">
      <div className="mx-auto grid max-w-[402px] grid-cols-4 gap-0.5 px-2 pb-[max(10px,env(safe-area-inset-bottom))] pt-2">
        {NAV.map(([label, href]) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-[54px] items-center justify-center rounded-[14px] px-1 py-[7px] text-center text-xs font-extrabold transition-colors ${
                active ? "bg-mint text-pine" : "text-muted"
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
