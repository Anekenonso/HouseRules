"use client";
/**
 * Bottom navigation mirroring the mockup's five destinations:
 * Home, Rules, Pay, Seller, Proof. Pricing is off-tab via the
 * home teaser; the real testnet household and enrol test are reached
 * from home, exactly as pricing is reached off-tab in the mockup.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

const ICONS = {
  Home: <path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1Z" />,
  Rules: <><path d="M4 7h8M18 7h2M4 17h2M12 17h8" strokeLinecap="round" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></>,
  Pay: <><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M3 10.5h18" /></>,
  Seller: <path d="M4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9M3.5 6.5 5 3h14l1.5 3.5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-5 0Z" />,
  Proof: <><path d="M12 3 5 5.5v5c0 4.6 3 8.4 7 10 4-1.6 7-5.4 7-10v-5Z" /><path d="m9 11.5 2 2 4-4.5" strokeLinecap="round" strokeLinejoin="round" /></>,
} as const;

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
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 border-t-[1.5px] border-line bg-card">
      <div className="mx-auto grid max-w-[402px] grid-cols-5 gap-0.5 px-2 pb-[max(10px,env(safe-area-inset-bottom))] pt-2">
        {NAV.map(([label, href]) => {
          const active = href === "/" ? pathname === "/" || pathname === "/payer" : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-[3px] rounded-[14px] px-0.5 py-[7px] text-center text-xs font-extrabold transition-colors ${
                active ? "bg-mint text-pine" : "text-muted"
              }`}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[23px] w-[23px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">{ICONS[label]}</svg>
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
