import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false,
  // In development the phone app opens the portal by this computer's network address.
  allowedDevOrigins: process.env.MINIO_PUBLISH_ADDRESS ? [process.env.MINIO_PUBLISH_ADDRESS] : [],
  outputFileTracingRoot: fileURLToPath(new URL("..", import.meta.url)),
  transpilePackages: ["@shop/shared"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
