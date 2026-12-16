/**
 * Multi-role browser session jar for the real testnet flow.
 *
 * One phone may rehearse payer, spender, and seller for the same household.
 * The old single `hr_session` cookie was overwritten when an invite was
 * accepted, losing the payer session in that browser. The jar keeps every
 * session token this browser legitimately received (household creation or
 * invite acceptance/recovery), while `hr_session` still names the active
 * role for existing API routes. Tokens live only in httpOnly cookies; the
 * database stores SHA-256 hashes, never raw tokens.
 */

export type SessionRole = "payer" | "spender" | "seller";

export interface SessionJarEntry {
  householdId: string;
  actorId: string;
  role: SessionRole;
  token: string;
}

export const MAX_SESSION_JAR_ENTRIES = 8;

const ROLES = new Set<SessionRole>(["payer", "spender", "seller"]);

function isEntry(value: unknown): value is SessionJarEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<SessionJarEntry>;
  return (
    typeof entry.householdId === "string" &&
    entry.householdId.length > 0 &&
    entry.householdId.length <= 80 &&
    typeof entry.actorId === "string" &&
    entry.actorId.length > 0 &&
    entry.actorId.length <= 80 &&
    typeof entry.role === "string" &&
    ROLES.has(entry.role as SessionRole) &&
    typeof entry.token === "string" &&
    /^[A-Za-z0-9_-]{32,80}$/.test(entry.token)
  );
}

export function sessionJarKey(entry: Pick<SessionJarEntry, "householdId" | "actorId" | "role">): string {
  return `${entry.householdId}:${entry.role}:${entry.actorId}`;
}

export function encodeSessionJar(entries: SessionJarEntry[]): string {
  const clean = mergeSessionJar([], entries);
  return Buffer.from(JSON.stringify(clean), "utf8").toString("base64url");
}

export function decodeSessionJar(value: string | undefined | null): SessionJarEntry[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as unknown;
    if (!Array.isArray(parsed)) return [];
    return mergeSessionJar([], parsed.filter(isEntry));
  } catch {
    return [];
  }
}

/**
 * Merge new entries over old ones. The same household actor keeps only its
 * newest token; unrelated roles/households are preserved. Newest entries
 * win the size cap so accepting a seller invite cannot evict payer/spender.
 */
export function mergeSessionJar(
  existing: SessionJarEntry[],
  additions: SessionJarEntry[],
): SessionJarEntry[] {
  const byKey = new Map<string, SessionJarEntry>();
  for (const entry of [...existing, ...additions]) {
    if (!isEntry(entry)) continue;
    const key = sessionJarKey(entry);
    byKey.delete(key);
    byKey.set(key, entry);
  }
  return [...byKey.values()].slice(-MAX_SESSION_JAR_ENTRIES);
}

export function findSessionJarEntry(
  entries: SessionJarEntry[],
  target: { householdId: string; actorId: string; role: SessionRole },
): SessionJarEntry | null {
  return entries.find((entry) => sessionJarKey(entry) === sessionJarKey(target)) ?? null;
}
