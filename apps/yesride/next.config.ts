import path from "node:path";
import type { NextConfig } from "next";

const native = process.env.YESRIDE_NATIVE === "1";
const nextConfig: NextConfig = {
  ...(native ? { output: "export", distDir: ".next-native" } : {}),
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: !native,
  partialPrefetching: !native,
  devIndicators: false,
  turbopack: {
    root: path.resolve(process.cwd(), "../.."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
