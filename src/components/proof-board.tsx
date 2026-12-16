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
    <div className="space-y-3">
      <ProofReceipt />

      <Card>
        <div className="flex items-center justify-between gap-3">
          <div>
            <Eyebrow>Archived evidence · testnet spike</Eyebrow>
            <h2 className="mt-1 text-lg font-bold">Real testnet hashes</h2>
          </div>
          <Badge tone="amber">testnet · no real money</Badge>
        </div>
        <p className="mt-1 text-sm text-black/60">
          From the contract spike: an approved payment succeeded, and unapproved and over-cap
          payments were submitted and failed with balances unchanged. Testnet XLM only — not tester
          proof, not mainnet, and a failed hash alone does not prove the refusal reason.
        </p>
        <ul className="mt-2 divide-y divide-black/5">
          {ARCHIVED_PROOF.map((row) => (
            <li key={row.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold">{row.label}</p>
                <Badge tone={row.outcome === "approved" ? "mint" : "clay"}>{row.outcome}</Badge>
              </div>
              <p className="text-sm text-black/60">{row.detail}</p>
              <p className="mt-1 break-all font-mono text-xs">{row.hash}</p>
              <a
                className="mt-1 inline-block text-sm font-bold text-pine underline"
                href={explorerTxUrl(row.hash)}
                target="_blank"
                rel="noreferrer"
              >
                View on Stellar explorer (testnet) →
              </a>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-3">
          <div>
            <Eyebrow>This demo session</Eyebrow>
            <h2 className="mt-1 text-lg font-bold">Simulated rows</h2>
          </div>
          <Badge tone="amber">no hash · proves nothing</Badge>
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
              <p className="text-sm text-black/60">{r.detail}</p>
              <p className="mt-1 flex items-center gap-2 text-xs text-black/50">
                <span>{r.at}</span>
                <Badge tone={r.status === "approved" ? "mint" : r.status === "refused" ? "clay" : "neutral"}>
                  {r.status}
                </Badge>
                <span>hash: none (simulated)</span>
              </p>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2 className="font-bold">Honest labels</h2>
        <p className="mt-1 text-sm text-black/70">
          Claim balance is dollars in the seller&apos;s on-chain claim address, not naira in a
          bank/OPay account. Partner payout is pending. The custom recipient-guard policy and
          smart-account-kit are unaudited. Payment amounts and destinations are public on-chain. No
          tester rows are claimed in this preview, and subscription willingness is claimed only
          where a real prepayment exists.
        </p>
      </Card>

      <ShareCard />
    </div>
  );
}
