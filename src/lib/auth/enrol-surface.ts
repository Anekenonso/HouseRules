import type { AuthRole } from "./passkey";

/** Frozen production origin (docs/DOMAIN-FREEZE.md, frozen 2026-12-15). */
export const FROZEN_ORIGIN = "https://houserules-pay.vercel.app";
export const FROZEN_RP_ID = "houserules-pay.vercel.app";

export const ENROL_ROLES: readonly AuthRole[] = ["payer", "spender", "seller"];

export function parseEnrolRole(value: string | null | undefined): AuthRole {
  return value === "spender" || value === "seller" ? value : "payer";
}

export function enrolPath(role: AuthRole): string {
  return `/enrol?role=${role}`;
}

export type OriginVerdict =
  | { kind: "frozen"; rpId: string }
  | { kind: "localhost-rehearsal"; rpId: "localhost" }
  | { kind: "blocked"; hostname: string; reason: string };

/**
 * Tester enrolment only on the frozen origin. Preview deployments get a
 * hard stop with a link to the frozen origin — a passkey created there
 * would be orphaned. Localhost is rehearsal-only and labelled as such.
 */
export function originVerdict(hostname: string): OriginVerdict {
  const host = hostname.toLowerCase();
  if (host === FROZEN_RP_ID) return { kind: "frozen", rpId: FROZEN_RP_ID };
  if (host === "localhost" || host === "127.0.0.1") {
    return { kind: "localhost-rehearsal", rpId: "localhost" };
  }
  return {
    kind: "blocked",
    hostname: host,
    reason:
      `This is ${host}, not the frozen origin ${FROZEN_RP_ID}. ` +
      "Enrolling here would orphan the passkey. Open the frozen link instead.",
  };
}

export function passkeyStorageKey(role: AuthRole): string {
  return `houserules.passkey.${role}`;
}

export function deviceKeyStorageKey(role: AuthRole): string {
  return `houserules.device-key.${role}`;
}

export type EnrolBannerKind = "success" | "error" | "info" | "working";

export interface EnrolBanner {
  kind: EnrolBannerKind;
  title: string;
  detail: string;
  nextStep: string;
  atMs: number;
  /** Full credential/public-key id; UI must display it truncated. */
  credentialId?: string;
}

/** Show enough of an id to match a record without printing the whole thing. */
export function truncateCredentialId(id: string): string {
  if (id.length <= 18) return id;
  return `${id.slice(0, 10)}…${id.slice(-6)}`;
}

export function formatBannerTimestamp(atMs: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(atMs));
}
