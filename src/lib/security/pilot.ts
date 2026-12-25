/**
 * Invite-only pilot gate + sponsor/relayer spend caps (F-02/F-11).
 *
 * Mainnet household creation requires a pilot code Austin issued:
 * deployment env holds only SHA-256 hashes of codes
 * (HOUSERULES_PILOT_CODES_SHA256, comma-separated hex), never codes.
 * A household created with a valid code is pilot_approved; mainnet
 * activation refuses households that are not. Testnet stays open for
 * rehearsal unless HOUSERULES_PILOT_REQUIRED=1.
 *
 * Per-day caps bound sponsor/relayer drain even with a leaked code:
 * activations/day and seller claim creations/day (2 XLM each), counted
 * in the database by UTC day. Env may lower, never raise past defaults
 * by more than the hard ceilings below.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { and, eq, gte, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/stores";
import { households, sellers } from "@/lib/db/schema";
import { activeNetwork } from "@/lib/stellar/network";

export const PILOT_CAPS = {
  activationsPerDay: 5,
  sellerClaimsPerDay: 10, // 10 x 2 XLM sponsor ceiling per day
} as const;

export function pilotRequired(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.HOUSERULES_PILOT_REQUIRED === "1" || activeNetwork().name === "mainnet";
}

export function pilotCodeValid(
  code: string | undefined,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!code) return false;
  const hashes = (env.HOUSERULES_PILOT_CODES_SHA256 ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter((h) => /^[0-9a-f]{64}$/.test(h));
  if (hashes.length === 0) return false;
  const digest = createHash("sha256").update(code).digest();
  return hashes.some((h) => timingSafeEqual(digest, Buffer.from(h, "hex")));
}

function capFromEnv(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? Math.min(n, fallback) : fallback;
}

function utcDayStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Throws a plain error when today's activation cap is reached. */
export async function assertActivationWithinDailyCap(database: Db): Promise<void> {
  const cap = capFromEnv(process.env.HOUSERULES_MAX_ACTIVATIONS_PER_DAY, PILOT_CAPS.activationsPerDay);
  const rows = await database
    .select({ count: sql<number>`count(*)::int` })
    .from(households)
    .where(
      and(
        eq(households.network, activeNetwork().name),
        eq(households.chainStatus, "active"),
        gte(households.updatedAt, utcDayStart()),
      ),
    );
  if ((rows[0]?.count ?? 0) >= cap) {
    throw new Error("daily activation cap reached; try again tomorrow");
  }
}

/** Throws a plain error when today's seller-claim (sponsor) cap is reached. */
export async function assertSellerClaimWithinDailyCap(database: Db): Promise<void> {
  const cap = capFromEnv(process.env.HOUSERULES_MAX_SELLER_CLAIMS_PER_DAY, PILOT_CAPS.sellerClaimsPerDay);
  const rows = await database
    .select({ count: sql<number>`count(*)::int` })
    .from(sellers)
    .where(and(eq(sellers.claimEnrolled, true), gte(sellers.updatedAt, utcDayStart())));
  if ((rows[0]?.count ?? 0) >= cap) {
    throw new Error("daily seller setup cap reached; try again tomorrow");
  }
}
