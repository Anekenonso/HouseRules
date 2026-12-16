import { ImageResponse } from "next/og";

/** Raster brand icon rendered from the same vector geometry as public/logo.svg. */
export function brandIconResponse(size: number) {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#f7fbf7" }}>
        <svg viewBox="0 0 64 64" width={size * 0.86} height={size * 0.86}>
          <path fill="#073d2a" fillRule="evenodd" d="M32 4 57 24.5V44H47V31L32 18 17 31v18h28v10H7V24.5Z"/>
  <path fill="none" stroke="#a8d92e" strokeLinecap="round" strokeLinejoin="round" strokeWidth="6" d="m23 37 6.5 6.5L42 29"/>
  <circle cx="49" cy="49" r="12.5" fill="#c8f169" stroke="#f7fbf7" strokeWidth="2.5"/>
  <path fill="none" stroke="#073d2a" strokeLinecap="round" strokeWidth="2.6" d="M49 42.5v13M53 45.2c-1-1.4-2.5-2-4-2-2.2 0-3.8 1.2-3.8 2.9 0 3.5 7.6 2.1 7.6 5.6 0 1.9-1.7 3.1-3.8 3.1-1.6 0-3-.6-4-1.7"/>
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
