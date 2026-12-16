import type { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { resolveDatabaseEnv } from "@/lib/db/env";
import {
  decodeSessionJar,
  encodeSessionJar,
  mergeSessionJar,
  type SessionJarEntry,
} from "@/lib/testnet/session-jar";
import { getSession, type ActorRole, type SessionActor } from "@/lib/testnet/store";
import { errorJson } from "../_shared";

export const SESSION_COOKIE = "hr_session";
export const SESSION_JAR_COOKIE = "hr_sessions";
export const RECOVERY_CHALLENGE_COOKIE = "hr_recovery_challenge";

const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export function database() {
  const resolved = resolveDatabaseEnv();
  if (!resolved.url) throw new Error("database is not configured on this deployment");
  return db(resolved.url);
}

export function cookieValue(request: Request, name: string): string | undefined {
  const cookie = request.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [cookieName, ...rest] = part.trim().split("=");
    if (cookieName === name) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return rest.join("=");
      }
    }
  }
  return undefined;
}

export function sessionToken(request: Request): string | undefined {
  return cookieValue(request, SESSION_COOKIE);
}

export function sessionJar(request: Request): SessionJarEntry[] {
  return decodeSessionJar(cookieValue(request, SESSION_JAR_COOKIE));
}

function cookieOptions(maxAge = SESSION_MAX_AGE_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

/**
 * Set the active role and preserve every other role session this browser
 * already holds. `preserved` is the previously active session resolved by
 * the caller, which migrates browsers created before the jar existed.
 */
export function withSession(
  response: NextResponse,
  entry: SessionJarEntry,
  request?: Request,
  preserved?: SessionJarEntry | null,
): NextResponse {
  const jar = mergeSessionJar(
    request ? sessionJar(request) : [],
    [...(preserved ? [preserved] : []), entry],
  );
  response.cookies.set(SESSION_COOKIE, entry.token, cookieOptions());
  response.cookies.set(SESSION_JAR_COOKIE, encodeSessionJar(jar), cookieOptions());
  return response;
}

/** Refresh the jar without changing the active role (legacy migration). */
export function withSessionJar(
  response: NextResponse,
  entries: SessionJarEntry[],
): NextResponse {
  response.cookies.set(SESSION_JAR_COOKIE, encodeSessionJar(entries), cookieOptions());
  return response;
}

export async function resolveSessionEntry(
  request: Request,
): Promise<SessionJarEntry | null> {
  const token = sessionToken(request);
  if (!token) return null;
  const actor = await getSession(database(), token);
  return actor ? { ...actor, token } : null;
}

/**
 * Sessions this browser can switch to without another enrolment. Jar
 * entries are validated against the DB; expired/revoked tokens are not
 * advertised. The active legacy cookie is included even before migration.
 */
export async function availableSessionEntries(
  request: Request,
  activeActor: SessionActor,
): Promise<SessionJarEntry[]> {
  const activeToken = sessionToken(request);
  const candidates = mergeSessionJar(sessionJar(request), [
    ...(activeToken ? [{ ...activeActor, token: activeToken }] : []),
  ]);
  const databaseClient = database();
  const validated = await Promise.all(
    candidates.map(async (entry) => {
      const actor = await getSession(databaseClient, entry.token);
      return actor &&
        actor.householdId === entry.householdId &&
        actor.actorId === entry.actorId &&
        actor.role === entry.role
        ? entry
        : null;
    }),
  );
  return mergeSessionJar([], validated.filter((entry): entry is SessionJarEntry => entry !== null));
}

export function publicSessionEntries(entries: SessionJarEntry[]) {
  return entries.map(({ householdId, actorId, role }) => ({ householdId, actorId, role }));
}

export async function requireActor(
  request: Request,
  roles?: ActorRole[],
): Promise<{ actor: SessionActor } | { response: NextResponse }> {
  const actor = await getSession(database(), sessionToken(request));
  if (!actor) {
    return { response: errorJson(401, "not_signed_in", "enrol or open your invite link first") };
  }
  if (roles && !roles.includes(actor.role)) {
    return { response: errorJson(403, "wrong_role", `this action needs role: ${roles.join(" or ")}`) };
  }
  return { actor };
}

export function firstName(value: unknown): string {
  if (typeof value !== "string") throw new Error("first name is required");
  const name = value.trim();
  if (!name || name.length > 40 || /\d{7,}/.test(name)) {
    throw new Error("use a first name only (no phone/account numbers)");
  }
  return name;
}

export function signerFromRow(row: {
  signerKind: "passkey" | "pin-ed25519" | null;
  signerPublicKey: string | null;
  credentialId: string | null;
}) {
  if (!row.signerKind || !row.signerPublicKey) throw new Error("signer is not enrolled yet");
  return {
    kind: row.signerKind,
    publicKey: row.signerPublicKey,
    ...(row.credentialId ? { credentialId: row.credentialId } : {}),
  };
}
