import type { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { resolveDatabaseEnv } from "@/lib/db/env";
import { getSession, type ActorRole, type SessionActor } from "@/lib/testnet/store";
import { errorJson } from "../_shared";

export const SESSION_COOKIE = "hr_session";

export function database() {
  const resolved = resolveDatabaseEnv();
  if (!resolved.url) throw new Error("database is not configured on this deployment");
  return db(resolved.url);
}

export function sessionToken(request: Request): string | undefined {
  const cookie = request.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

export function withSession(response: NextResponse, token: string): NextResponse {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60,
  });
  return response;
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
