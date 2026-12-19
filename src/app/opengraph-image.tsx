import { ImageResponse } from "next/og";
import { NETWORK_LABELS } from "@/lib/network-labels";

/** Share card: product name + one-line pitch + gated honest label. */
export const alt =
  "HouseRules — No cash, no accusation. A payer gives a family member spending power that can only pay approved sellers, under a cap, revocable instantly, with public proof. Test preview, no real money.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "72px",
          background: "#fdf8ec",
          color: "#17352b",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 36 }}>
          <svg viewBox="0 0 64 64" width="150" height="150" aria-hidden="true" focusable="false">
      <path fill="#073d2a" fillRule="evenodd" d="M32 4 57 24.5V44H47V31L32 18 17 31v18h28v10H7V24.5Z"/>
  <path fill="none" stroke="#a8d92e" strokeLinecap="round" strokeLinejoin="round" strokeWidth="6" d="m23 37 6.5 6.5L42 29"/>
  <circle cx="49" cy="49" r="12.5" fill="#c8f169" stroke="#f7fbf7" strokeWidth="2.5"/>
  <path fill="none" stroke="#073d2a" strokeLinecap="round" strokeWidth="2.6" d="M49 42.5v13M53 45.2c-1-1.4-2.5-2-4-2-2.2 0-3.8 1.2-3.8 2.9 0 3.5 7.6 2.1 7.6 5.6 0 1.9-1.7 3.1-3.8 3.1-1.6 0-3-.6-4-1.7"/>
    </svg>
          <div style={{ fontSize: 92, fontWeight: 800, letterSpacing: -2 }}>HouseRules</div>
        </div>
        <div style={{ fontSize: 44, marginTop: 24, lineHeight: 1.25 }}>
          No cash, no accusation. Spending power that can only pay
          approved sellers, under a cap, revocable instantly — with public proof.
        </div>
        <div style={{ fontSize: 32, marginTop: 40, color: "#073d2a" }}>
          {`${NETWORK_LABELS.badge} · guided-example refusals have no public receipt`}
        </div>
      </div>
    ),
    size,
  );
}
