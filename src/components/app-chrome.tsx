"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BottomNav } from "@/components/bottom-nav";
import { HouseRulesLogo } from "@/components/logo";
import { NETWORK_LABELS } from "@/lib/network-labels";

/** Guided-example surface, clearly separated from the real app. */
const DEMO_ROUTES = ["/demo", "/payer", "/spender", "/seller"];

export function AppHeader() {
  const pathname = usePathname();
  const badge =
    pathname === "/" || pathname.startsWith("/about")
      ? null
      : DEMO_ROUTES.some((route) => pathname.startsWith(route))
        ? NETWORK_LABELS.demoBadge
        : NETWORK_LABELS.badge;
  return (
    <header className="flex items-center justify-between gap-3">
      <Link href="/" aria-label="HouseRules home" className="flex items-center gap-2 text-lg font-semibold text-pine-dark">
        <HouseRulesLogo className="h-8 w-8 shrink-0" />
        <span>House<span className="text-pine-dark">Rules</span></span>
      </Link>
      {badge ? <span className="shrink-0 whitespace-nowrap rounded-md bg-mint px-2.5 py-1 text-xs font-semibold text-pine-dark">{badge}</span> : null}
    </header>
  );
}

/**
 * One five-tab nav everywhere (Home/Rules/Pay/Seller/Proof), always
 * pointing at the real household — never at the guided-example
 * screens, which are reached only by their explicit links.
 */
export function RouteAwareNav() {
  return <BottomNav />;
}
