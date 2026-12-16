"use client";
/**
 * Bottom navigation mirroring the mockup's five destinations:
 * Home, Rules, Pay, Seller, Proof. Pricing is off-tab via the
 * home teaser; the real testnet household and enrol test are reached
 * from home, exactly as pricing is reached off-tab in the mockup.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  ["Home", "/"],
  ["Rules", "/payer/rules"],
  ["Pay", "/spender/pay"],
  ["Seller", "/seller/claim"],
  ["Proof", "/proof"],
] as const;

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 border-t border-black/10 bg-cream/95 backdrop-blur">
      <div className="mx-auto grid max-w-md grid-cols-5 sm:max-w-2xl">
        {NAV.map(([label, href]) => {
          const active = href === "/" ? pathname === "/" || pathname === "/payer" : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 py-2 text-center text-xs font-bold sm:text-sm ${
                active ? "text-pine" : "text-pine-dark/60"
              }`}
            >
              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${active ? "bg-pine" : "bg-transparent"}`} />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
