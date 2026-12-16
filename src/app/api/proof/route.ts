/**
 * GET  /api/proof?kind=payment&limit=50 — proof page data (testnet).
 * POST /api/proof — archive a validated proof row.
 *
 * Simulated rows must have txHash null; recorded rows require a real
 * 64-hex hash. Duplicates (same id, or same hash+kind, same content)
 * return the prior row with 200; conflicting reuse returns 409.
 */
import {
  PROOF_KINDS,
  toProofPageData,
  validateProofRow,
  type ProofKind,
} from "@/lib/proof/archive";
import { checkWriteAuth } from "@/lib/api-auth";
import { apiStores, clientBucket, errorJson, json, readJsonBody, testnetGuard } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = testnetGuard();
  if (guard) return guard;
  const url = new URL(request.url);
  const kindParam = url.searchParams.get("kind");
  if (kindParam && !(PROOF_KINDS as readonly string[]).includes(kindParam)) {
    return errorJson(400, "invalid_kind", `kind must be one of ${PROOF_KINDS.join(", ")}`);
  }
  const limitParam = Number(url.searchParams.get("limit") ?? 100);
  const { proofStore, storeMode, databaseEnv } = apiStores();
  // Summary always covers the full archive; rows honour kind/limit.
  const page = toProofPageData(await proofStore.list({ limit: 500 }));
  const limit = Number.isSafeInteger(limitParam) ? limitParam : 100;
  const rows = page.rows
    .filter((r) => !kindParam || r.kind === (kindParam as ProofKind))
    .slice(0, Math.min(Math.max(limit, 1), 500));
  return json({ ok: true, storeMode, databaseEnv, ...page, rows });
}

export async function POST(request: Request) {
  const guard = testnetGuard();
  if (guard) return guard;
  const auth = checkWriteAuth(request);
  if (!auth.ok) return errorJson(auth.status, auth.code, auth.message);
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const validation = validateProofRow(parsed.body);
  if (!validation.ok) {
    return errorJson(400, "invalid_proof_row", "proof row failed validation", {
      issues: validation.issues,
    });
  }
  const { proofStore, rateLimiter } = apiStores();
  if (!rateLimiter.checkAndRecord(clientBucket(request, "proof")).allowed) {
    return errorJson(429, "rate_limited", "too many proof submissions; retry later");
  }
  const outcome = await proofStore.add(validation.row);
  if (outcome.kind === "conflict") {
    return errorJson(409, "proof_conflict", outcome.reason, { row: outcome.row });
  }
  return json(
    {
      ok: true,
      network: "testnet",
      duplicate: outcome.kind === "duplicate",
      row: outcome.row,
    },
    outcome.kind === "duplicate" ? 200 : 201,
  );
}
