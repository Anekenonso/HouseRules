import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "HouseRules",
    short_name: "HouseRules",
    description:
      "Family spending with the rules in the account: approved sellers, a cap, instant revoke, public proof.",
    start_url: "/",
    display: "standalone",
    background_color: "#f7fbf7",
    theme_color: "#073d2a",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/pwa-icon-192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon-512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icon-512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
