#!/usr/bin/env node
/**
 * Backfill missing recorded-refusal proof rows (testnet only).
 *
 * Why: submitted refusal transactions were recorded on payment_intents
 * (status "refused", note "recorded_refusal", tx_hash set) but their
 * proof_rows were silently dropped when the refusal reason failed to
 * decode. This script finds exactly those intents, re-verifies each
 * hash on-chain, and inserts the missing proof row.
 *
 * Safety:
 * - Dry-run by default. Nothing is written without --apply.
 * - Idempotent: intents that already have a recorded_refusal proof row
 *   are excluded, and inserts use ON CONFLICT DO NOTHING, so re-running
 *   is a no-op.
 * - Each hash must verify FAILED via Soroban RPC, and its envelope must
 *   decode to a single USDC SAC `transfer` from the household smart
 *   account. Anything else is skipped and reported, never inserted.
 * - The refusal code is decoded from diagnostic events. Only a known
 *   HouseRules code (4108/3221/3016/3000) is stored; otherwise
 *   refusal_code stays NULL and the row is labelled reason-not-decoded.
 *   The expected probe code is never substituted: a submitted failure
 *   can fail for another reason (the 2026-12-16 probes failed on a
 *   footprint/storage error in __check_auth, not 4108/3221).
 * - The database URL is read from the terminal environment only and is
 *   never printed (only the variable name it came from). Never paste it
 *   in chat. Deploy the proof-archiving fix before --apply, so
 *   /api/proof can read back null-code rows.
 *
 * Usage (from the repo root, after `pnpm install`):
 *   printf 'Paste Neon direct/unpooled URL (input hidden): '
 *   read -s DATABASE_URL; echo; export DATABASE_URL
 *   node scripts/backfill-refusal-proof.mjs           # dry-run
 *   node scripts/backfill-refusal-proof.mjs --apply   # insert
 *   unset DATABASE_URL
 */
import { pathToFileURL } from "node:url";
import { neon } from "@neondatabase/serverless";
import {
  Address,
  Networks,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

export const TESTNET_RPC_URL = "https://soroban-testnet.stellar.org";
export const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const KNOWN_REFUSAL_CODES = new Set([4108, 3221, 3016, 3000]);

// Same candidate order as src/lib/db/env.ts (Neon/Vercel naming).
export const DATABASE_ENV_CANDIDATES = [
  "DATABASE_URL",
  "HOUSERULES_DB_DATABASE_URL",
  "POSTGRES_URL",
  "DATABASE_URL_UNPOOLED",
  "HOUSERULES_DB_DATABASE_URL_UNPOOLED",
  "POSTGRES_URL_NON_POOLING",
];

export function resolveDatabaseEnv(env = process.env) {
  for (const name of DATABASE_ENV_CANDIDATES) {
    const raw = env[name]?.trim().replace(/^["']|["']$/g, "");
    if (raw && /^postgres(ql)?:\/\//i.test(raw) && !/redacted|replace|example\.invalid/i.test(raw)) {
      return { url: raw, source: name };
    }
  }
  return { url: null, source: null };
}

/**
 * Collect contract error codes + host error kinds from parsed XDR
 * diagnostic/contract events (the SDK returns objects, not base64
 * strings) or base64 strings. Mirrors refusalCodeFromDiagnostics in
 * src/lib/stellar/relayer.ts; kept standalone so this script runs
 * without a TypeScript build.
 */
export function collectDiagnosticErrors(events) {
  const contractCodes = [];
  const hostErrors = [];
  const seen = new WeakSet();
  const walk = (node, depth = 0) => {
    if (depth > 16 || node === null || node === undefined) return;
    if (typeof node === "string") {
      for (const parse of [
        () => xdr.DiagnosticEvent.fromXDR(node, "base64"),
        () => xdr.ContractEvent.fromXDR(node, "base64"),
      ]) {
        try {
          walk(parse(), depth + 1);
          return;
        } catch {
          // try next shape
        }
      }
      const match = node.match(/#\s*(\d{3,6})\b/);
      if (match && KNOWN_REFUSAL_CODES.has(Number(match[1]))) {
        contractCodes.push(Number(match[1]));
      }
      return;
    }
    if (typeof node !== "object" || node instanceof Uint8Array) return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    if (node.type === "sceContract" && Number.isInteger(node.contractCode)) {
      contractCodes.push(node.contractCode);
    } else if (
      typeof node.type === "string" &&
      node.type.startsWith("sce") &&
      node.code !== undefined
    ) {
      const codeName =
        typeof node.code === "object" ? node.code?.name ?? String(node.code) : String(node.code);
      hostErrors.push(`${node.type}:${codeName}`);
    }
    for (const value of Object.values(node)) walk(value, depth + 1);
  };
  for (const event of events ?? []) walk(event);
  return { contractCodes, hostErrors: [...new Set(hostErrors)] };
}

/** Known refusal code, or null. Unknown contract codes are reported, not stored. */
export function refusalCodeFromDiagnostics(events) {
  const { contractCodes } = collectDiagnosticErrors(events);
  return contractCodes.find((code) => KNOWN_REFUSAL_CODES.has(code)) ?? null;
}

/** Decode a single token-transfer invoke operation; null if not that shape. */
export function decodeTransferOperation(op) {
  if (!op || op.type !== "invokeHostFunction") return null;
  const func = op.func;
  if (!func || func.type !== "hostFunctionTypeInvokeContract") return null;
  const invoke = func.invokeContract;
  if (!invoke || String(invoke.functionName) !== "transfer") return null;
  const args = invoke.args ?? [];
  if (args.length !== 3) return null;
  try {
    const from = scValToNative(args[0]);
    const to = scValToNative(args[1]);
    const amount = scValToNative(args[2]);
    if (typeof from !== "string" || typeof to !== "string") return null;
    return {
      from,
      to,
      token: Address.fromScAddress(invoke.contractAddress).toString(),
      amountStroops: BigInt(amount).toString(),
    };
  } catch {
    return null;
  }
}

export function decodeEnvelopeTransfer(envelopeXdr) {
  const base64 =
    typeof envelopeXdr === "string" ? envelopeXdr : envelopeXdr.toXDR("base64");
  const tx = TransactionBuilder.fromXDR(base64, Networks.TESTNET);
  if (tx.operations.length !== 1) return null;
  return decodeTransferOperation(tx.operations[0]);
}

/** Build the proof_rows insert values for one verified intent. */
export function buildProofRow({ intent, ledger, createdAtIso, transfer, refusalCode }) {
  return {
    id: `proof_${intent.tx_hash.slice(0, 32)}`,
    household_id: intent.household_id,
    kind: "recorded_refusal",
    network: "testnet",
    simulated: false,
    tx_hash: intent.tx_hash,
    ledger,
    smart_account: transfer.from,
    seller: transfer.to,
    token: transfer.token,
    amount_stroops: transfer.amountStroops,
    amount_kobo: intent.amount_kobo,
    refusal_code: refusalCode,
    seller_name: intent.seller_display_name ?? "",
    consent_tier: "public_anonymous",
    attestation: refusalCode
      ? "Recorded testnet refusal (backfilled from payment intent; verified FAILED on-chain); balances unchanged apart from fee."
      : "Recorded testnet refusal (backfilled from payment intent; verified FAILED on-chain); refusal reason not decoded from diagnostics; balances unchanged apart from fee.",
    created_at: createdAtIso,
  };
}

const MISSING_INTENTS_SQL = `
  SELECT pi.idempotency_key, pi.household_id, pi.seller_id,
         pi.amount_kobo, pi.tx_hash, pi.created_at,
         h.smart_account,
         s.claim_address AS seller_claim_address,
         s.display_name AS seller_display_name
  FROM payment_intents pi
  JOIN households h ON h.id = pi.household_id
  LEFT JOIN sellers s ON s.id = pi.seller_id
  WHERE pi.status = 'refused'
    AND pi.note = 'recorded_refusal'
    AND pi.tx_hash IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM proof_rows pr
      WHERE pr.tx_hash = pi.tx_hash AND pr.kind = 'recorded_refusal'
    )
  ORDER BY pi.created_at ASC`;

const INSERT_SQL = `
  INSERT INTO proof_rows (
    id, household_id, kind, network, simulated, tx_hash, ledger,
    smart_account, seller, token, amount_stroops, amount_kobo,
    refusal_code, seller_name, consent_tier, attestation, created_at
  ) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17
  )
  ON CONFLICT DO NOTHING
  RETURNING id`;

function parseArgs(argv) {
  const args = { apply: false, rpcUrl: TESTNET_RPC_URL };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--apply") args.apply = true;
    else if (argv[i] === "--rpc" && argv[i + 1]) args.rpcUrl = argv[++i];
    else if (argv[i] === "--help" || argv[i] === "-h") args.help = true;
    else throw new Error(`unknown argument: ${argv[i]} (use --apply and/or --rpc <testnet-url>)`);
  }
  if (!/testnet/i.test(args.rpcUrl)) {
    throw new Error("refusing non-testnet RPC URL; this backfill is testnet only");
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("Usage: node scripts/backfill-refusal-proof.mjs [--apply] [--rpc <testnet-url>]");
    console.log("Dry-run by default. Database URL comes from the environment; never paste it in chat.");
    return;
  }
  const { url, source } = resolveDatabaseEnv();
  if (!url) {
    throw new Error(
      `no database URL in environment (looked for ${DATABASE_ENV_CANDIDATES.join(", ")}); ` +
        "set it in your terminal only, never in chat",
    );
  }
  console.log(`database URL source: ${source} (value not printed)`);
  console.log(args.apply ? "mode: APPLY (inserts enabled)" : "mode: DRY-RUN (no writes; pass --apply to insert)");

  const sql = neon(url);
  const server = new rpc.Server(args.rpcUrl);
  const intents = await sql.query(MISSING_INTENTS_SQL);
  console.log(`refused recorded_refusal intents missing a proof row: ${intents.length}`);

  let inserted = 0;
  let alreadyPresent = 0;
  let skipped = 0;
  for (const intent of intents) {
    const hash = intent.tx_hash;
    const skip = (reason) => {
      skipped++;
      console.log(`SKIP ${hash} — ${reason}`);
    };
    let got;
    try {
      got = await server.getTransaction(hash);
    } catch (error) {
      skip(`RPC getTransaction failed: ${error instanceof Error ? error.message : error}`);
      continue;
    }
    if (got.status !== "FAILED") {
      skip(`on-chain status is ${got.status}, not FAILED`);
      continue;
    }
    let transfer;
    try {
      transfer = decodeEnvelopeTransfer(got.envelopeXdr);
    } catch {
      transfer = null;
    }
    if (!transfer) {
      skip("envelope does not decode to a single transfer invoke");
      continue;
    }
    if (transfer.token !== USDC_SAC) {
      skip(`transfer token ${transfer.token} is not the testnet USDC SAC`);
      continue;
    }
    if (!intent.smart_account || transfer.from !== intent.smart_account) {
      skip(`transfer from ${transfer.from} != household smart account ${intent.smart_account ?? "(none)"}`);
      continue;
    }
    if (
      intent.seller_claim_address &&
      transfer.to !== intent.seller_claim_address
    ) {
      skip(`transfer to ${transfer.to} != seller claim address ${intent.seller_claim_address}`);
      continue;
    }
    if (/^[GC][A-Z2-7]{55}$/.test(intent.seller_id) && transfer.to !== intent.seller_id) {
      skip(`transfer to ${transfer.to} != intent destination ${intent.seller_id}`);
      continue;
    }
    const events = [
      ...(got.diagnosticEventsXdr ?? []),
      ...(got.events?.contractEventsXdr ?? []),
    ];
    const { contractCodes, hostErrors } = collectDiagnosticErrors(events);
    const refusalCode =
      contractCodes.find((code) => KNOWN_REFUSAL_CODES.has(code)) ?? null;
    const createdAtIso = got.createdAt
      ? new Date(got.createdAt * 1000).toISOString()
      : new Date(intent.created_at).toISOString();
    const row = buildProofRow({
      intent,
      ledger: got.ledger,
      createdAtIso,
      transfer,
      refusalCode,
    });
    console.log(
      `${args.apply ? "INSERT" : "WOULD INSERT"} ${hash} ledger=${got.ledger} ` +
        `from=${transfer.from} to=${transfer.to} amountStroops=${transfer.amountStroops} ` +
        `refusalCode=${refusalCode ?? "null (reason not decoded)"}` +
        (contractCodes.length ? ` contractCodes=[${contractCodes.join(",")}]` : "") +
        (hostErrors.length ? ` hostErrors=[${hostErrors.join(",")}]` : ""),
    );
    if (!args.apply) continue;
    const result = await sql.query(INSERT_SQL, [
      row.id,
      row.household_id,
      row.kind,
      row.network,
      row.simulated,
      row.tx_hash,
      row.ledger,
      row.smart_account,
      row.seller,
      row.token,
      row.amount_stroops,
      row.amount_kobo,
      row.refusal_code,
      row.seller_name,
      row.consent_tier,
      row.attestation,
      row.created_at,
    ]);
    if (result.length > 0) inserted++;
    else alreadyPresent++;
  }

  console.log(
    `done: ${intents.length} candidate(s), inserted=${inserted}, ` +
      `alreadyPresent=${alreadyPresent}, skipped=${skipped}` +
      (args.apply ? "" : " (dry-run: nothing written)"),
  );
  if (skipped > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`backfill failed: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  });
}
