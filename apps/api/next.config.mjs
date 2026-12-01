export default {
  experimental:
    process.env.VPAY_BUILD_THREADS === "1"
      ? { workerThreads: true, webpackBuildWorker: false, cpus: 1 }
      : {},
  serverExternalPackages: ["@stellar/stellar-sdk", "pg"],
};
