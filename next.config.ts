
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client", ".prisma/client"],

  typescript: {
    ignoreBuildErrors: false,
  },

  reactStrictMode: false,

  allowedDevOrigins: ["*.space-z.ai"],
};

export default nextConfig;
