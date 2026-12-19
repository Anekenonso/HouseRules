"use client";
/**
 * One bottom navigation everywhere, mirroring the mockup's five
 * destinations: Home, Rules, Pay, Seller, Proof. On the real
 * household routes the same five tabs anchor into the household
 * sections instead of leaving for the example screens, so the
 * premium mockup system and the real flow share one nav.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const ICONS = {
  Home: <path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1Z" />,
  Rules: <><path d="M4 7h8M18 7h2M4 17h2M12 17h8" strokeLinecap="round" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></>,
  Pay: <><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M3 10.5h18" /></>,
  Seller: <path d="M4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9M3.5 6.5 5 3h14l1.5 3.5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-5 0Z" />,
  Proof: <><path d="M12 3 5 5.5v5c0 4.6 3 8.4 7 10 4-1.6 7-5.4 7-10v-5Z" /><path d="m9 11.5 2 2 4-4.5" strokeLinecap="round" strokeLinejoin="round" /></>,
} as const;

type Label = keyof typeof ICONS;

const DEMO_NAV: ReadonlyArray<readonly [Label, string]> = [
  ["Home", "/"],
  ["Rules", "/payer/rules"],
  ["Pay", "/spender/pay"],
  ["Seller", "/seller/claim"],
  ["Proof", "/proof"],
];

/** Same five tabs; Rules/Pay/Seller jump to the household sections. */
const HOUSEHOLD_NAV: ReadonlyArray<readonly [Label, string]> = [
  ["Home", "/"],
  ["Rules", "/household#payer-controls"],
  ["Pay", "/household#pay-approved-seller"],
  ["Seller", "/household#seller-claim"],
  ["Proof", "/proof"],
];

export function BottomNav() {
  const pathname = usePathname();
  const [hash, setHash] = useState("");
  useEffect(() => {
    const sync = () => setHash(window.location.hash);
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [pathname]);

  const household = (pathname.startsWith("/testnet") || pathname.startsWith("/household")) || pathname.startsWith("/enrol");
  const nav = household ? HOUSEHOLD_NAV : DEMO_NAV;

  function isActive(label: Label, href: string): boolean {
    if (label === "Home") return pathname === "/";
    if (label === "Proof") return pathname === "/proof" || pathname.startsWith("/proof/");
    if (household) {
      if (!(pathname.startsWith("/testnet") || pathname.startsWith("/household"))) return false;
      return hash === `#${href.split("#")[1]}`;
    }
    if (label === "Rules") return pathname.startsWith("/payer");
    if (label === "Pay") return pathname.startsWith("/spender");
    if (label === "Seller") return pathname.startsWith("/seller");
    return pathname === href;
  }

  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 border-t-2 border-line bg-white shadow-[0_-2px_12px_rgb(7_61_42/0.08)]">
      <div className="mx-auto grid max-w-md grid-cols-5 gap-1 px-2 pb-[max(8px,env(safe-area-inset-bottom))] pt-2 sm:max-w-3xl">
        {nav.map(([label, href]) => {
          const active = isActive(label, href);
          return (
            <Link
              key={label}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-[13px] font-semibold transition-colors ${
                active ? "bg-pine-dark font-bold text-white" : "text-ink hover:bg-mint"
              }`}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">{ICONS[label]}</svg>
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
