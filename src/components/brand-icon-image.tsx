import { ImageResponse } from "next/og";

/** Raster brand icon rendered from the simplified small-size geometry (house + check, no coin). */
export function brandIconResponse(size: number) {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#f7fbf7" }}>
        <svg viewBox="0 0 64 64" width={size * 0.86} height={size * 0.86}>
          <path fill="#073d2a" fillRule="evenodd" d="M32 4 57 24.5V44H47V31L32 18 17 31v18h28v10H7V24.5Z"/>
  <path fill="none" stroke="#a8d92e" strokeLinecap="round" strokeLinejoin="round" strokeWidth="7.5" d="m21 38 8 8L44 28"/>
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
