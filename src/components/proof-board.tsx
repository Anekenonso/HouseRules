"use client";
/**
 * Proof page: real saved test receipts first (household rows from
 * /api/proof, then the earlier spike rows), example activity and the
 * example receipt last. Real and example are never blended.
 */
import { useEffect, useState } from "react";
import { ARCHIVED_PROOF, explorerTxUrl } from "@/lib/demo-data";
import { formatNaira } from "@/lib/money/format";
import { useDemo } from "./demo-state";
import { ProofReceipt } from "./proof-receipt";
import { ShareCard } from "./share-card";
import { Badge, Card, Eyebrow } from "./ui";

interface ProofRow {
  id: string;
  kind: string;
  txHash: string;
  explorerUrl?: string;
  ledger?: number;
  smartAccount?: string;
  seller?: string;
  token?: string;
  amountStroops?: string;
  refusalCode?: number | null;
  refusal?: { title?: string; plain?: string } | null;
  attestation?: string;
  proves?: string;
  doesNotProve?: string;
  createdAt?: string;
}

/** Rule-proving = approved payment, or refusal decoded from chain. */
function isRuleProving(row: ProofRow): boolean {
  return row.kind === "payment" || (row.kind === "recorded_refusal" && row.refusalCode != null);
}

function shortAddress(address?: string): string | null {
  if (!address) return null;
  return address.length > 14 ? `${address.slice(0, 6)}…${address.slice(-6)}` : address;
}

function rowTitle(row: ProofRow): string {
  if (row.kind === "payment") return "Approved seller paid";
  if (row.refusal?.title) return `Refused — ${row.refusal.title.toLowerCase()}`;
  return "Submitted payment refused (reason not decoded)";
}

export function ProofBoard() {
  const { state } = useDemo();
  const [rows, setRows] = useState<ProofRow[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/proof", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body: { rows?: ProofRow[] }) => {
        if (!cancelled) setRows(Array.isArray(body.rows) ? body.rows : []);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const ruleProving = (rows ?? []).filter(isRuleProving);
  const undecided = (rows ?? []).filter((row) => !isRuleProving(row));

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center justify-between gap-3">
          <div>
            <Eyebrow>Saved test receipts</Eyebrow>
            <h2 className="mt-1 text-base font-semibold">Real household receipts anyone can check</h2>
          </div>
          <Badge tone="neutral">test preview · no real money</Badge>
        </div>
        <p className="mt-1 text-sm text-muted">
          {rows
            ? `${ruleProving.length} rule-proving receipts: approved payments went through; unapproved and over-cap payments were refused by the account rules, balances unchanged apart from the fee.`
            : "Approved payments and rule refusals, each with a public receipt."}{" "}
          Test value only — a receipt never proves naira landed in a bank or OPay account.
        </p>
        {rows === null && !loadError ? (
          <p className="mt-3 text-sm text-muted" role="status">Loading saved receipts…</p>
        ) : loadError ? (
          <p className="mt-3 text-sm font-semibold text-clay" role="alert">
            Saved receipts could not load just now. The earlier receipts below still check out.
          </p>
        ) : rows && ruleProving.length > 0 ? (
          <ul className="mt-2 divide-y divide-black/5">
            {ruleProving.map((row) => (
              <li key={row.id} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="font-semibold">{rowTitle(row)}</p>
                  <Badge tone={row.kind === "payment" ? "mint" : "clay"}>
                    {row.kind === "payment" ? "approved" : "refused"}
                  </Badge>
                </div>
                <p className="text-sm text-muted">
                  {row.amountStroops
                    ? `${(Number(row.amountStroops) / 10_000_000).toLocaleString("en-NG")} test dollars`
                    : "Test dollars"}
                  {row.refusalCode ? ` · rule code ${row.refusalCode}` : ""}
                  {row.ledger ? ` · ledger ${row.ledger}` : ""}
                  {row.createdAt ? ` · ${new Date(row.createdAt).toLocaleDateString("en-NG")}` : ""}
                </p>
                {row.refusal?.plain ? <p className="text-sm text-muted">{row.refusal.plain}</p> : null}
                {row.attestation ? <p className="text-sm text-muted">{row.attestation}</p> : null}
                {shortAddress(row.smartAccount) || shortAddress(row.seller) ? (
                  <p className="text-xs text-muted">
                    {shortAddress(row.smartAccount) ? `Household account ${shortAddress(row.smartAccount)}` : ""}
                    {shortAddress(row.smartAccount) && shortAddress(row.seller) ? " · " : ""}
                    {shortAddress(row.seller) ? `Seller ${shortAddress(row.seller)}` : ""}
                  </p>
                ) : null}
                <p className="mt-1 break-all font-mono text-xs">{row.txHash}</p>
                <a
                  className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-pine-dark underline"
                  href={row.explorerUrl ?? explorerTxUrl(row.txHash)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Check this receipt →
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted">No household receipts saved yet.</p>
        )}
      </Card>

      {undecided.length > 0 ? (
        <Card>
          <Eyebrow>Submitted, undecided</Eyebrow>
          <h2 className="mt-1 text-base font-semibold">Failed before the rules ran — not rule proof</h2>
          <p className="mt-1 text-sm text-muted">
            These payments were submitted and failed before the account rules could refuse them.
            They are shown for completeness and are never counted as proof the rules work.
          </p>
          <ul className="mt-2 divide-y divide-black/5">
            {undecided.map((row) => (
              <li key={row.id} className="py-3">
                <p className="font-semibold">Submitted payment failed (undecided)</p>
                <p className="mt-1 break-all font-mono text-xs">{row.txHash}</p>
                <a
                  className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-pine underline"
                  href={row.explorerUrl ?? explorerTxUrl(row.txHash)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Check this receipt →
                </a>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <Eyebrow>Contracts</Eyebrow>
        <h2 className="mt-1 text-base font-semibold">Rule contracts anyone can inspect</h2>
        <dl className="mt-2 space-y-2 text-sm">
          <div><dt className="font-semibold">Approved-seller guard</dt><dd className="break-all font-mono text-xs">CB35EQNL2TBNADVRKGUQC7UD35DAGKBALCNAVWVI756WK3KT5ZHD54CB</dd></div>
          <div><dt className="font-semibold">Spending limit</dt><dd className="break-all font-mono text-xs">CCC4SB7Q64CR6UBKZ2VW4BQCPZJBER6CZONRMBNVHX6DP2LVUJ3AJZ3Q</dd></div>
          <div><dt className="font-semibold">USDC token</dt><dd className="break-all font-mono text-xs">CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA</dd></div>
        </dl>
      </Card>

      <Card>
        <Eyebrow>Earlier test receipts</Eyebrow>
        <h2 className="mt-1 text-base font-semibold">First rule checks</h2>
        <ul className="mt-2 divide-y divide-black/5">
          {ARCHIVED_PROOF.map((row) => (
            <li key={row.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold">{row.label}</p>
                <Badge tone={row.outcome === "approved" ? "mint" : "clay"}>{row.outcome}</Badge>
              </div>
              <p className="text-sm text-muted">{row.detail}</p>
              <p className="mt-1 break-all font-mono text-xs">{row.hash}</p>
              <a
                className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-pine-dark underline"
                href={explorerTxUrl(row.hash)}
                target="_blank"
                rel="noreferrer"
              >
                Check this receipt →
              </a>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-3">
          <div>
            <Eyebrow>This example</Eyebrow>
            <h2 className="mt-1 text-base font-semibold">Example activity</h2>
          </div>
          <Badge tone="neutral">example · no public receipt</Badge>
        </div>
        <ul className="mt-2 divide-y divide-black/5">
          {state.records.slice(0, 10).map((r) => (
            <li key={r.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="font-medium">{r.title}</p>
                {r.amountKobo !== undefined && (
                  <p className="shrink-0 font-semibold tabular-nums">{formatNaira(r.amountKobo)}</p>
                )}
              </div>
              <p className="text-sm text-muted">{r.detail}</p>
              <p className="mt-1 flex items-center gap-2 text-xs text-muted">
                <span>{r.at}</span>
                <Badge tone={r.status === "approved" ? "mint" : r.status === "refused" ? "clay" : "neutral"}>
                  {r.status}
                </Badge>
                <span>no public receipt</span>
              </p>
            </li>
          ))}
        </ul>
      </Card>

      <ProofReceipt />

      <Card>
        <h2 className="font-bold">What to know</h2>
        <p className="mt-1 text-sm text-muted">
          Money waiting for a seller is in test dollars, not naira in a bank or OPay account. Bank
          payout is not live yet. Amounts and destinations on public receipts can be seen by
          anyone. No tester results are claimed here.
        </p>
      </Card>

      <ShareCard />
    </div>
  );
}
