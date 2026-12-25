import { randomBytes } from "node:crypto";
import { NETWORK } from "@/lib/testnet/constants";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Server-issued single-use WebAuthn challenge for the enrolment test
 * surface. Stateless: nothing is stored, no credential is registered
 * server-side or on-chain by this route. The client checks the returned
 * challenge inside clientDataJSON (checkClientData) so a stale/replayed
 * ceremony fails plainly. Real account registration is a later gate step.
 */
export function GET() {
  const challenge = randomBytes(32).toString("base64url");
  return NextResponse.json(
    { ok: true, challenge, network: NETWORK.name, purpose: "enrolment-device-test-only" },
    { headers: { "cache-control": "no-store" } },
  );
}
