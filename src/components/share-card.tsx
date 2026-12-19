"use client";
/**
 * Share card actions: native share sheet where available, copy-link
 * fallback, and download of the generated share image
 * (/opengraph-image). The card carries the product name, pitch, and
 * the gated honest label; the link goes back to this site.
 */
import { useState } from "react";
import { Badge, Button, Card, Eyebrow } from "./ui";
import { HouseRulesLogo } from "./logo";
import { NETWORK_LABELS } from "@/lib/network-labels";

export function ShareCard() {
  const [status, setStatus] = useState<string | null>(null);

  async function share() {
    const url = window.location.origin + "/";
    const payload = {
      title: "HouseRules — No cash, no accusation",
      text: `No cash, no accusation. Spending power that can only pay approved sellers, under a cap, revocable instantly, with public proof. ${NETWORK_LABELS.metadataSuffix}`,
      url,
    };
    try {
      if (navigator.share) {
        await navigator.share(payload);
        setStatus("Shared.");
        return;
      }
      throw new Error("no native share");
    } catch {
      try {
        await navigator.clipboard.writeText(url);
        setStatus("Link copied.");
      } catch {
        setStatus(url);
      }
    }
  }

  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <HouseRulesLogo className="h-10 w-10 shrink-0" />
          <div>
          <Eyebrow>Share</Eyebrow>
          <h2 className="mt-1 text-base font-semibold">Share HouseRules</h2>
          </div>
        </div>
        <Badge tone="neutral">{NETWORK_LABELS.badge}</Badge>
      </div>
      <p className="mt-2 text-sm font-normal text-muted">
        The card carries the name, the pitch, and the honest label:{" "}
        {NETWORK_LABELS.badge.toLowerCase()}, guided-example refusals have no
        public receipt.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={share}>Share / copy link</Button>
        <a
          className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card-2 px-4 py-2 text-sm font-semibold text-pine-dark transition-colors hover:border-pine/50"
          href="/opengraph-image"
          download="houserules-share-card.png"
        >
          Download card image
        </a>
      </div>
      {status ? <p className="mt-2 break-all text-sm text-muted">{status}</p> : null}
    </Card>
  );
}
