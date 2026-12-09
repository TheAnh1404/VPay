import path from "node:path";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

const nextConfig = (phase: string): NextConfig => ({
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
  ...(process.env.VPAY_NEXT_OUTPUT === "standalone"
    ? {
        output: "standalone" as const,
        outputFileTracingRoot: path.join(__dirname, "../.."),
      }
    : {}),
  experimental:
    process.env.VPAY_BUILD_THREADS === "1"
      ? { workerThreads: true, webpackBuildWorker: false, cpus: 1 }
      : {},
  images: { unoptimized: true },
});

export default nextConfig;
