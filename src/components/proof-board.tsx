"use client";
/**
 * Proof page, network-scoped: mainnet tester rows first, seller exits
 * with exact net, archived testnet evidence labelled testnet, example
 * activity last with no receipt. Counts never blend networks; every
 * row's explorer link is derived from that row's network by the API.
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
  network: "testnet" | "mainnet";
  txHash: string | null;
  explorerUrl?: string | null;
  amountStroops?: string | null;
  refusalCode?: number | null;
  refusal?: { title?: string } | null;
  fundingSource?: "own" | "seeded" | null;
  seededAmountStroops?: string | null;
  pairLabel?: string | null;
  repeatOfTxHash?: string | null;
  exitGrossKobo?: number | null;
  exitFeeKobo?: number | null;
  exitNetKobo?: number | null;
  exitApp?: string | null;
  attestation?: string | null;
  createdAt?: string;
}

function rowTitle(row: ProofRow): string {
  if (row.kind === "payment") return row.repeatOfTxHash ? "Approved seller paid (repeat)" : "Approved seller paid";
  if (row.kind === "seller_exit") return "Seller cash-out";
  if (row.refusal?.title) return `Refused — ${row.refusal.title.toLowerCase()}`;
  return "Submitted payment refused (reason not decoded)";
}

function disclosure(row: ProofRow): string {
  const parts: string[] = [];
  if (row.pairLabel) parts.push(row.pairLabel);
  if (row.fundingSource === "seeded") {
    parts.push(
      `seeded${row.seededAmountStroops ? ` ${(Number(row.seededAmountStroops) / 10_000_000).toLocaleString("en-NG")} USDC` : ""} (disclosed)`,
    );
  } else if (row.fundingSource === "own") {
    parts.push("own money");
  }
  if (row.createdAt) parts.push(new Date(row.createdAt).toLocaleDateString("en-NG"));
  return parts.join(" · ");
}

function RowList({ rows, unit }: { rows: ProofRow[]; unit: string }) {
  return (
    <ul className="mt-2 divide-y divide-black/5">
      {rows.map((row) => (
        <li key={row.id} className="py-3">
          <div className="flex items-start justify-between gap-3">
            <p className="font-semibold">{rowTitle(row)}</p>
            <Badge tone={row.kind === "payment" || row.kind === "seller_exit" ? "mint" : "clay"}>
              {row.kind === "payment" ? "approved" : row.kind === "seller_exit" ? "exit" : "refused"}
            </Badge>
          </div>
          <p className="text-sm text-muted">
            {row.amountStroops
              ? `${(Number(row.amountStroops) / 10_000_000).toLocaleString("en-NG")} ${unit}`
              : unit}
            {row.refusalCode ? ` · rule code ${row.refusalCode}` : ""}
            {disclosure(row) ? ` · ${disclosure(row)}` : ""}
          </p>
          {row.kind === "seller_exit" && row.exitNetKobo != null ? (
            <p className="text-sm text-muted">
              Gross {formatNaira(row.exitGrossKobo ?? 0)} − fee {formatNaira(row.exitFeeKobo ?? 0)} = exact net{" "}
              {formatNaira(row.exitNetKobo)}
              {row.exitApp ? ` via ${row.exitApp}` : ""}. The hash proves the on-chain leg; naira credit is
              evidenced separately, never by the hash alone.
            </p>
          ) : null}
          {row.txHash ? <p className="mt-1 break-all font-mono text-xs">{row.txHash}</p> : null}
          {row.explorerUrl ? (
            <a
              className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-pine-dark underline"
              href={row.explorerUrl}
              target="_blank"
              rel="noreferrer"
            >
              Check this receipt →
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function ProofBoard() {
  const { state } = useDemo();
  const [mainnetRows, setMainnetRows] = useState<ProofRow[] | null>(null);
  const [testnetRows, setTestnetRows] = useState<ProofRow[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = (network: string) =>
      fetch(`/api/proof?network=${network}`, { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error(String(res.status))),
      );
    Promise.all([load("mainnet"), load("testnet")])
      .then(([mainnet, testnet]: Array<{ rows?: ProofRow[] }>) => {
        if (cancelled) return;
        setMainnetRows(Array.isArray(mainnet.rows) ? mainnet.rows : []);
        setTestnetRows(Array.isArray(testnet.rows) ? testnet.rows : []);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const exits = (mainnetRows ?? []).filter((row) => row.kind === "seller_exit");
  const testerRows = (mainnetRows ?? []).filter((row) => row.kind !== "seller_exit");
  const loading = mainnetRows === null && !loadError;

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center justify-between gap-3">
          <div>
            <Eyebrow>Mainnet tester receipts</Eyebrow>
            <h2 className="mt-1 text-base font-semibold">Real household receipts anyone can check</h2>
          </div>
          <Badge tone="neutral">mainnet · real USDC</Badge>
        </div>
        <p className="mt-1 text-sm text-muted">
          Approved payments went through. Unapproved and over-cap payments were refused by the
          account rules, with balances unchanged apart from the fee. A receipt proves the on-chain
          payment; it never proves naira landed in a bank or OPay account. Seeded money is
          disclosed per row.
        </p>
        {loading ? (
          <p className="mt-3 text-sm text-muted" role="status">Loading saved receipts…</p>
        ) : loadError ? (
          <p className="mt-3 text-sm font-semibold text-clay" role="alert">
            Saved receipts could not load just now. The archived receipts below still check out.
          </p>
        ) : testerRows.length > 0 ? (
          <RowList rows={testerRows} unit="USDC" />
        ) : (
          <p className="mt-3 text-sm text-muted">No mainnet tester receipts saved yet.</p>
        )}
      </Card>

      {exits.length > 0 ? (
        <Card>
          <Eyebrow>Seller exits</Eyebrow>
          <h2 className="mt-1 text-base font-semibold">Exact net, recorded before confirm</h2>
          <RowList rows={exits} unit="USDC" />
        </Card>
      ) : null}

      <Card>
        <div className="flex items-center justify-between gap-3">
          <div>
            <Eyebrow>Archived testnet evidence</Eyebrow>
            <h2 className="mt-1 text-base font-semibold">Test receipts — no real money</h2>
          </div>
          <Badge tone="neutral">testnet</Badge>
        </div>
        {testnetRows && testnetRows.length > 0 ? (
          <RowList rows={testnetRows} unit="test dollars" />
        ) : (
          <p className="mt-3 text-sm text-muted">No archived testnet household receipts.</p>
        )}
        <ul className="mt-2 divide-y divide-black/5">
          {ARCHIVED_PROOF.map((row) => (
            <li key={row.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold">{row.label} (testnet spike)</p>
                <Badge tone={row.outcome === "approved" ? "mint" : "clay"}>{row.outcome}</Badge>
              </div>
              <p className="text-sm text-muted">{row.detail}</p>
              <p className="mt-1 break-all font-mono text-xs">{row.hash}</p>
              <a
                className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-pine-dark underline"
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
        <h2 className="text-base font-semibold">What to know</h2>
        <p className="mt-1 text-sm text-muted">
          Money waiting for a seller is USDC on Stellar, not naira in a bank or OPay account.
          Amounts and destinations on public receipts can be seen by anyone. Testnet rows are
          archived evidence only and are never counted as mainnet proof.
        </p>
      </Card>

      <ShareCard />
    </div>
  );
}
