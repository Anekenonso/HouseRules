"use client";
/**
 * Proof page body: this session's demo rows (hashless, labelled)
 * alongside the archived testnet-spike evidence (real testnet hashes
 * with explorer links). The two are never blended: demo rows prove
 * nothing, archived rows prove testnet rule enforcement only.
 */
import { ARCHIVED_PROOF, explorerTxUrl } from "@/lib/demo-data";
import { formatNaira } from "@/lib/money/format";
import { useDemo } from "./demo-state";
import { ProofReceipt } from "./proof-receipt";
import { ShareCard } from "./share-card";
import { Badge, Card, Eyebrow } from "./ui";

export function ProofBoard() {
  const { state } = useDemo();
  return (
    <div className="space-y-[14px]">
      <ProofReceipt />

      <Card>
        <div className="flex items-center justify-between gap-3">
          <div>
            <Eyebrow>Saved test receipts</Eyebrow>
            <h2 className="mt-1 text-[17px] font-extrabold leading-[1.2]">Receipts anyone can check</h2>
          </div>
          <Badge tone="amber">testnet · no real money</Badge>
        </div>
        <p className="mt-1 text-sm text-muted">
          An approved payment went through. Unapproved and over-cap payments were refused and balances stayed unchanged. Test value only — not real money, and a refused receipt alone does not prove why it was refused.
        </p>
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
                className="mt-1 inline-block text-sm font-bold text-pine underline"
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
            <h2 className="mt-1 text-[17px] font-extrabold leading-[1.2]">Example activity</h2>
          </div>
          <Badge tone="amber">example · no public receipt</Badge>
        </div>
        <ul className="mt-2 divide-y divide-black/5">
          {state.records.slice(0, 10).map((r) => (
            <li key={r.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold">{r.title}</p>
                {r.amountKobo !== undefined && (
                  <p className="shrink-0 font-bold">{formatNaira(r.amountKobo)}</p>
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

      <Card>
        <h2 className="font-bold">What to know</h2>
        <p className="mt-1 text-sm text-muted">
          Money waiting for a seller is in test dollars, not naira in a bank or OPay account. Bank payout is not live yet. Amounts and destinations on public receipts can be seen by anyone. No tester results are claimed here.
        </p>
      </Card>

      <ShareCard />
    </div>
  );
}
