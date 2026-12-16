/**
 * Shared mobile-first UI primitives (cream / pine mockup palette).
 * Keep these dumb and presentational; state lives in demo-state.tsx.
 */
import Link from "next/link";

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-3xl border border-black/10 bg-white p-5 shadow-[0_2px_16px_rgb(20_35_28/0.06)] ${className}`}>{children}</section>;
}

export function DemoBanner() {
  return (
    <p className="rounded-2xl bg-amber-soft px-4 py-3 text-sm font-semibold">
      Demo / testnet preview — figures are examples, no real money moved, and simulated payments and
      refusals have no hash.
    </p>
  );
}

export function PrimaryLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="flex min-h-14 items-center justify-center rounded-2xl bg-pine px-5 py-4 text-center text-base font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine">
      {children}
    </Link>
  );
}

export function Eyebrow({ children, className = "text-pine" }: { children: React.ReactNode; className?: string }) {
  return <p className={`text-xs font-extrabold uppercase tracking-[0.14em] ${className}`}>{children}</p>;
}

export function Badge({ tone = "mint", children }: { tone?: "mint" | "amber" | "clay" | "neutral"; children: React.ReactNode }) {
  const tones = {
    mint: "bg-mint text-pine-dark",
    amber: "bg-amber-soft text-ink",
    clay: "bg-clay-soft text-clay",
    neutral: "bg-black/5 text-black/70",
  } as const;
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${tones[tone]}`}>{children}</span>;
}

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "danger" | "ghost" | "lime";
};

export function Button({ variant = "primary", className = "", ...props }: ButtonProps) {
  const variants = {
    primary: "bg-pine text-white disabled:bg-black/20",
    danger: "bg-clay text-white disabled:bg-black/20",
    ghost: "border border-black/15 bg-white text-ink disabled:text-black/30",
    lime: "bg-lime text-pine-dark disabled:bg-black/20",
  } as const;
  return (
    <button
      type="button"
      {...props}
      className={`min-h-12 rounded-2xl px-4 py-3 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine disabled:cursor-not-allowed ${variants[variant]} ${className}`}
    />
  );
}

export const inputClass =
  "mt-1 min-h-12 w-full rounded-2xl border border-black/15 bg-white px-4 py-3 text-base font-semibold text-ink focus:border-pine focus:outline-2 focus:outline-mint";

export function Field({
  id,
  label,
  children,
  hint,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div>
      <label className="block text-sm font-bold" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint ? <p className="mt-1 text-xs text-black/60">{hint}</p> : null}
    </div>
  );
}

/** Parse a naira text input to integer kobo; NaN-safe (returns 0). */
export function nairaInputToKobo(value: string): number {
  const naira = Number(value.replace(/[,\s₦]/g, ""));
  if (!Number.isFinite(naira) || naira <= 0) return 0;
  return Math.round(naira * 100);
}

export function nowLabel(): string {
  return new Date().toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" });
}

const AVATAR_TONES = ["bg-amber-soft", "bg-mint", "bg-[#e1eefb]", "bg-clay-soft"] as const;

/** Pastel initial avatar, as on the mockup's people/seller rows. */
export function Avatar({ name, index = 0 }: { name: string; index?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <span aria-hidden="true" className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-pine-dark ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
      {initials}
    </span>
  );
}

/** Centred approved/refused result panel from the mockup. */
export function ResultPanel({ ok, title, children }: { ok: boolean; title: string; children: React.ReactNode }) {
  return (
    <section aria-live="polite" className={`rounded-3xl border-2 p-6 text-center ${ok ? "border-pine bg-mint" : "border-clay bg-clay-soft"}`}>
      <span aria-hidden="true" className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full text-3xl font-extrabold text-white ${ok ? "bg-pine" : "bg-clay"}`}>
        {ok ? "✓" : "✕"}
      </span>
      <h2 className="mt-3 text-2xl font-extrabold">{title}</h2>
      {children}
    </section>
  );
}
