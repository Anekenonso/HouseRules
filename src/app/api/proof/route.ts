/**
 * GET  /api/proof?kind=payment&limit=50&network=mainnet — proof page
 * data for one network (default: active; counts never blend networks).
 * POST /api/proof — archive a validated proof row.
 *
 * Simulated rows must have txHash null; recorded rows require a real
 * 64-hex hash. Duplicates (same id, or same hash+kind, same content)
 * return the prior row with 200; conflicting reuse returns 409.
 */
import { NETWORK } from "@/lib/testnet/constants";
import {
  PROOF_KINDS,
  toProofPageData,
  validateProofRow,
  type ProofKind,
} from "@/lib/proof/archive";
import { checkWriteAuth } from "@/lib/api-auth";
import { apiStores, clientBucket, errorJson, json, readJsonBody, networkGuard } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = networkGuard();
  if (guard) return guard;
  const url = new URL(request.url);
  const kindParam = url.searchParams.get("kind");
  if (kindParam && !(PROOF_KINDS as readonly string[]).includes(kindParam)) {
    return errorJson(400, "invalid_kind", `kind must be one of ${PROOF_KINDS.join(", ")}`);
  }
  const networkParam = url.searchParams.get("network");
  if (networkParam && networkParam !== "testnet" && networkParam !== "mainnet") {
    return errorJson(400, "invalid_network", "network must be testnet or mainnet");
  }
  const network = (networkParam ?? NETWORK.name) as "testnet" | "mainnet";
  const limitParam = Number(url.searchParams.get("limit") ?? 100);
  const { proofStore, storeMode, databaseEnv } = apiStores();
  // Summary covers this network's archive only; rows honour kind/limit.
  const [scoped, other] = await Promise.all([
    proofStore.list({ network, limit: 500 }),
    proofStore.list({ network: network === "mainnet" ? "testnet" : "mainnet", limit: 500 }),
  ]);
  const page = toProofPageData(scoped, new Date(), network);
  const countsByNetwork = {
    [network]: scoped.length,
    [network === "mainnet" ? "testnet" : "mainnet"]: other.length,
  };
  const limit = Number.isSafeInteger(limitParam) ? limitParam : 100;
  const rows = page.rows
    .filter((r) => !kindParam || r.kind === (kindParam as ProofKind))
    .slice(0, Math.min(Math.max(limit, 1), 500));
  return json({ ok: true, storeMode, databaseEnv, ...page, countsByNetwork, rows });
}

export async function POST(request: Request) {
  const guard = networkGuard();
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
      network: validation.row.network,
      duplicate: outcome.kind === "duplicate",
      row: outcome.row,
    },
    outcome.kind === "duplicate" ? 200 : 201,
  );
}
