import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

export default (phase) => ({
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
  experimental:
    process.env.VPAY_BUILD_THREADS === "1"
      ? { workerThreads: true, webpackBuildWorker: false, cpus: 1 }
      : {},
  serverExternalPackages: ["@stellar/stellar-sdk", "pg"],
});
