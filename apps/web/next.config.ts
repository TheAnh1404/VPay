import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental:
    process.env.VPAY_BUILD_THREADS === "1"
      ? { workerThreads: true, webpackBuildWorker: false, cpus: 1 }
      : {},
  images: { unoptimized: true },
};

export default nextConfig;
