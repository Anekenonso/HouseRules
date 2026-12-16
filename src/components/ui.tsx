/**
 * Shared mobile-first UI primitives (cream / pine mockup palette).
 * Keep these dumb and presentational; state lives in demo-state.tsx.
 */
import Link from "next/link";

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const hero = className.includes("bg-pine-dark") || className.includes("bg-gradient");
  return (
    <section
      className={`rounded-[20px] border-[1.5px] border-line bg-card p-4 ${hero ? "hero-card" : ""} ${className}`}
    >
      {children}
    </section>
  );
}

export function DemoBanner() {
  return (
    <p className="flex items-center gap-2 rounded-full border border-line bg-card/70 px-3 py-2 text-xs font-bold text-muted">
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber" />
      Demo preview · example figures · no real money · simulated actions have no public reference
    </p>
  );
}

export function PrimaryLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="flex min-h-14 items-center justify-center rounded-2xl bg-pine px-[18px] py-[15px] text-center text-[17px] font-extrabold text-white transition-colors hover:bg-pine-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine">
      {children}
    </Link>
  );
}

export function Eyebrow({ children, className = "text-pine" }: { children: React.ReactNode; className?: string }) {
  return <p className={`text-[13px] font-extrabold uppercase tracking-[0.14em] ${className}`}>{children}</p>;
}

export function Badge({ tone = "mint", children }: { tone?: "mint" | "amber" | "clay" | "neutral"; children: React.ReactNode }) {
  const tones = {
    mint: "bg-mint text-pine-dark",
    amber: "bg-amber-soft text-ink",
    clay: "bg-clay-soft text-clay",
    neutral: "bg-black/5 text-muted",
  } as const;
  return <span className={`inline-block rounded-full px-2.5 py-[5px] text-[12.5px] font-extrabold leading-none ${tones[tone]}`}>{children}</span>;
}

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "danger" | "ghost" | "lime";
};

export function Button({ variant = "primary", className = "", ...props }: ButtonProps) {
  const variants = {
    primary: "bg-pine text-white disabled:bg-black/20",
    danger: "bg-clay text-white disabled:bg-black/20",
    ghost: "border-[1.5px] border-line bg-card-2 text-ink disabled:text-black/30",
    lime: "bg-lime text-[#12351f] disabled:bg-black/20",
  } as const;
  return (
    <button
      type="button"
      {...props}
      className={`min-h-12 rounded-2xl px-[18px] py-[15px] text-[17px] font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine disabled:cursor-not-allowed ${variants[variant]} ${className}`}
    />
  );
}

export const inputClass =
  "mt-1.5 min-h-[52px] w-full rounded-[18px] border-2 border-line bg-card px-4 py-3 text-base font-bold text-ink transition-colors placeholder:font-semibold placeholder:text-muted/70 focus:border-pine focus:outline-none focus:ring-4 focus:ring-mint";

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
      <label className="block text-[15px] font-extrabold" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint ? <p className="mt-1.5 text-[13.5px] font-semibold leading-[1.45] text-muted">{hint}</p> : null}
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

const AVATAR_TONES = ["bg-lime", "bg-amber", "bg-[#9fe3c0]", "bg-[#a8d8f0]", "bg-[#f6c1b8]"] as const;

/** Pastel initial avatar, as on the mockup's people/seller rows. */
export function Avatar({ name, index = 0 }: { name: string; index?: number }) {
  const initials = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <span aria-hidden="true" className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[17px] font-extrabold text-[#12351f] ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
      {initials}
    </span>
  );
}

/** Centred approved/refused result panel from the mockup. */
export function ResultPanel({ ok, title, children }: { ok: boolean; title: string; children: React.ReactNode }) {
  return (
    <section aria-live="polite" className={`rounded-[22px] border-2 px-[18px] py-[22px] text-center [animation:screen-in_.3s_ease_both] ${ok ? "border-pine bg-mint" : "border-clay bg-clay-soft"}`}>
      <span aria-hidden="true" className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full text-[27px] font-extrabold leading-[1.05] text-white ${ok ? "bg-pine" : "bg-clay"}`}>
        {ok ? "✓" : "✕"}
      </span>
      <h2 className="mt-3 text-2xl font-extrabold leading-[1.05]">{title}</h2>
      {children}
    </section>
  );
}

/** Mockup screen head: persona context line, then plain-outcome title. */
export function ScreenHead({ greet, title }: { greet: string; title: string }) {
  return (
    <div>
      <p className="text-[15px] font-bold text-muted">{greet}</p>
      <h1 className="mb-4 mt-1 text-[27px] font-extrabold leading-[1.05]">{title}</h1>
    </div>
  );
}
