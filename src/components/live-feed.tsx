"use client";
/**
 * Payer live feed / record list. In the product this is backed by
 * public receipts; in the demo every row is simulated and hashless,
 * and is labelled that way so it is never mistaken for proof.
 */
import { formatNaira } from "@/lib/money/format";
import { useDemo } from "./demo-state";
import { Badge, Card, Eyebrow } from "./ui";

export function LiveFeed({ limit = 8 }: { limit?: number }) {
  const { state } = useDemo();
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <div>
          <Eyebrow>Live feed</Eyebrow>
          <h2 className="mt-1 text-lg font-bold">What happened, as it happens</h2>
        </div>
        <Badge tone="amber">demo records · no hash</Badge>
      </div>
      <ul className="mt-2 divide-y divide-black/5">
        {state.records.slice(0, limit).map((r) => (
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
      <p className="text-xs text-black/60">
        A real payment or deliberately submitted refusal would carry a public receipt number here.
        Simulated rows never do.
      </p>
    </Card>
  );
}
