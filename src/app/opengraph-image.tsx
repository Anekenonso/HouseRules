import { ImageResponse } from "next/og";

/** Share card: product name + one-line pitch + honest testnet label. */
export const alt =
  "HouseRules — family spending with rules in the account. Approved sellers, a cap, instant pause. Testnet demo, no real money.";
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
        <div style={{ fontSize: 92, fontWeight: 800, letterSpacing: -2 }}>
          HouseRules
        </div>
        <div style={{ fontSize: 44, marginTop: 24, lineHeight: 1.25 }}>
          Family spending with the rules in the account: only approved
          sellers, under a cap, revocable instantly — with public proof.
        </div>
        <div style={{ fontSize: 32, marginTop: 40, color: "#8a5a12" }}>
          Stellar testnet demo · no real money · simulated refusals have no hash
        </div>
      </div>
    ),
    size,
  );
}
