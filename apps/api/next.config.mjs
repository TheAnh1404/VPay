import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

const monorepoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export default (phase) => ({
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
  ...(process.env.VPAY_NEXT_OUTPUT === "standalone"
    ? { output: "standalone", outputFileTracingRoot: monorepoRoot }
    : {}),
  experimental:
    process.env.VPAY_BUILD_THREADS === "1"
      ? { workerThreads: true, webpackBuildWorker: false, cpus: 1 }
      : {},
  serverExternalPackages: ["@stellar/stellar-sdk", "pg"],
});
