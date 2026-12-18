/**
 * Shared mobile-first UI primitives (cream / pine mockup palette).
 * Keep these dumb and presentational; state lives in demo-state.tsx.
 */
import Link from "next/link";

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const hero = className.includes("bg-pine-dark") || className.includes("bg-gradient");
  return (
    <section
      className={`rounded-2xl border border-line bg-card p-5 ${hero ? "hero-card" : ""} ${className}`}
    >
      {children}
    </section>
  );
}

export function DemoBanner() {
  return (
    <p className="flex items-center gap-2 rounded-xl border border-line bg-card/80 px-3 py-2 text-xs font-medium text-muted">
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber" />
      Demo preview · example figures · no real money · example actions have no public receipt
    </p>
  );
}

export function PrimaryLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="flex min-h-12 items-center justify-center rounded-xl bg-pine px-5 py-3 text-center text-base font-semibold text-white transition-colors hover:bg-pine-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine">
      {children}
    </Link>
  );
}

export function Eyebrow({ children, className = "text-pine" }: { children: React.ReactNode; className?: string }) {
  return <p className={`text-xs font-medium tracking-[0.01em] ${className}`}>{children}</p>;
}

export function Badge({ tone = "mint", children }: { tone?: "mint" | "amber" | "clay" | "neutral"; children: React.ReactNode }) {
  const tones = {
    mint: "bg-mint text-pine-dark",
    amber: "bg-amber-soft text-ink",
    clay: "bg-clay-soft text-clay",
    neutral: "bg-black/5 text-muted",
  } as const;
  return <span className={`inline-block rounded-md px-2 py-1 text-xs font-medium leading-none ${tones[tone]}`}>{children}</span>;
}

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "danger" | "ghost" | "lime";
};

export function Button({ variant = "primary", className = "", ...props }: ButtonProps) {
  const variants = {
    primary: "bg-pine text-white hover:bg-pine-dark disabled:bg-black/20",
    danger: "bg-clay text-white disabled:bg-black/20",
    ghost: "border border-line bg-card-2 text-ink hover:border-pine/50 disabled:text-black/30",
    lime: "bg-lime text-[#12351f] disabled:bg-black/20",
  } as const;
  return (
    <button
      type="button"
      {...props}
      className={`min-h-11 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine disabled:cursor-not-allowed ${variants[variant]} ${className}`}
    />
  );
}

export const inputClass =
  "mt-1.5 min-h-12 w-full rounded-xl border border-line bg-card px-4 py-3 text-base font-medium text-ink transition-colors placeholder:font-normal placeholder:text-muted focus:border-pine focus:outline-none focus:ring-2 focus:ring-mint";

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
      <label className="block text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint ? <p className="mt-1.5 text-xs font-normal leading-relaxed text-muted">{hint}</p> : null}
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

/* Restrained green-family tints only — amber/blue/pink avatars competed with the lime accent. */
const AVATAR_TONES = ["bg-lime", "bg-mint", "bg-[#9fe3c0]", "bg-page-2", "bg-card-2"] as const;

/** Pastel initial avatar, as on the mockup's people/seller rows. */
export function Avatar({ name, index = 0 }: { name: string; index?: number }) {
  const initials = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <span aria-hidden="true" className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-[#12351f] ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
      {initials}
    </span>
  );
}

/** Centred approved/refused result panel from the mockup. */
export function ResultPanel({ ok, title, children }: { ok: boolean; title: string; children: React.ReactNode }) {
  return (
    <section aria-live="polite" className={`rounded-2xl border px-5 py-6 text-center [animation:screen-in_.25s_cubic-bezier(0.22,1,0.36,1)_both] ${ok ? "border-pine bg-card" : "border-clay bg-card"}`}>
      <span aria-hidden="true" className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full text-white ${ok ? "bg-pine" : "bg-clay"}`}>
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {ok ? <path d="m5 12 5 5L20 7" /> : <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>}
        </svg>
      </span>
      <h2 className="mt-3 text-2xl font-semibold leading-tight">{title}</h2>
      {children}
    </section>
  );
}

/** Mockup screen head: persona context line, then plain-outcome title. */
export function ScreenHead({ greet, title }: { greet: string; title: string }) {
  return (
    <div>
      <p className="text-sm font-medium text-muted">{greet}</p>
      <h1 className="mb-4 mt-1 text-3xl font-semibold leading-tight">{title}</h1>
    </div>
  );
}
