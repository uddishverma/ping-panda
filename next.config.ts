import type { NextConfig } from "next";
const config: NextConfig = {
  serverExternalPackages: ["node:sqlite"],
  poweredByHeader: false,
  experimental: { cpus: 1 },
  distDir: process.env.NEXT_BUILD_DIR || ".next",
};
export default config;
