import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      { source: "/pricing", destination: "/#pricing", permanent: false },
      { source: "/seller", destination: "/seller/claim", permanent: false },
    ];
  },
};

export default nextConfig;
