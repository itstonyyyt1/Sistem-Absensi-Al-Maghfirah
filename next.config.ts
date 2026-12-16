
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client", ".prisma/client"],

  typescript: {
    ignoreBuildErrors: false,
  },

  reactStrictMode: false,

  allowedDevOrigins: ["*.space-z.ai"],

  headers() {
    // Tell search engines not to index internal surfaces. The admin UI and
    // all API endpoints are app-specific, never meant to appear in search
    // results. X-Robots-Tag is honored by Google/Bing as a defense-in-depth
    // signal on top of robots.txt rules and admin/layout noindex metadata.
    const noindex: Array<{ key: string; value: string }> = [
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ];

    return [
      {
        source: "/api/:path*",
        headers: noindex,
      },
      {
        source: "/admin/:path*",
        headers: noindex,
      },
    ];
  },
};

export default nextConfig;
