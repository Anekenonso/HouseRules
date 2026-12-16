"use client";
/**
 * Share card actions: native share sheet where available, copy-link
 * fallback, and download of the generated share image
 * (/opengraph-image). The card carries the product name, pitch, and
 * the honest testnet label; the link goes back to this site.
 */
import { useState } from "react";
import { Badge, Button, Card, Eyebrow } from "./ui";
import { HouseRulesLogo } from "./logo";

export function ShareCard() {
  const [status, setStatus] = useState<string | null>(null);

  async function share() {
    const url = window.location.origin + "/";
    const payload = {
      title: "HouseRules",
      text: "Family spending with the rules in the account: approved sellers, a cap, instant pause, public proof. Testnet demo, no real money.",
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
          <HouseRulesLogo className="h-11 w-11 shrink-0" />
          <div>
          <Eyebrow>Share</Eyebrow>
          <h2 className="mt-1 text-[17px] font-extrabold leading-[1.2]">Share HouseRules</h2>
          </div>
        </div>
        <Badge tone="amber">testnet demo</Badge>
      </div>
      <p className="mt-1 text-sm text-muted">
        The card carries the name, the pitch, and the honest label: testnet
        demo, no real money, example refusals have no public receipt.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={share}>Share / copy link</Button>
        <a
          className="inline-flex items-center rounded-full border border-black/15 px-4 py-2 text-sm font-bold text-pine-dark"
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
