import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import readline from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { enableWindowsJobCleanup } from "./dev-all-windows.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const apiDir = path.join(rootDir, "apps", "api");
const webDir = path.join(rootDir, "apps", "web");

const API_PORT = 4000;
const WEB_PORT = 3000;
const API_ORIGIN = process.env.VPAY_API_ORIGIN?.trim() || `http://127.0.0.1:${API_PORT}`;
const HEALTH_URL = `${API_ORIGIN.replace(/\/+$/, "")}/api/v1/health`;
const WEB_URL = `http://localhost:${WEB_PORT}`;
const API_READY_TIMEOUT_MS = 60_000;
const WEB_READY_TIMEOUT_MS = 60_000;
const WORKER_RETRY_DELAYS_MS = [2000, 5000, 10000];

const isWindows = process.platform === "win32";
const useColor = Boolean(process.stdout.isTTY);

const COLORS = {
  "dev:all": "\x1b[36m",
  api: "\x1b[32m",
  worker: "\x1b[33m",
  web: "\x1b[35m",
};
const RESET = "\x1b[0m";

function formatTag(name) {
  const label = `[${name}]`;
  if (!useColor || !COLORS[name]) return label;
  return `${COLORS[name]}${label}${RESET}`;
}

function logInfo(name, message) {
  process.stdout.write(`${formatTag(name)} ${message}\n`);
}

function logError(name, message) {
  process.stderr.write(`${formatTag(name)} ${message}\n`);
}

function parseEnvFile(filePath) {
  const values = {};
  if (!existsSync(filePath)) return values;
  const content = readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    values[key] = val;
  }
  return values;
}

function loadAppEnv(dir) {
  // Match @next/env precedence: .env < .env.development < .env.local < .env.development.local < process.env
  const files = [".env", ".env.development", ".env.local", ".env.development.local"];
  const foundFiles = [];
  const merged = {};
  for (const file of files) {
    const fullPath = path.join(dir, file);
    if (existsSync(fullPath)) {
      foundFiles.push(file);
      Object.assign(merged, parseEnvFile(fullPath));
    }
  }
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) merged[k] = v;
  }
  return { foundFiles, env: merged };
}

function inspectEnvironment() {
  const apiEnvInfo = loadAppEnv(apiDir);
  const webEnvInfo = loadAppEnv(webDir);

  if (apiEnvInfo.foundFiles.length === 0) {
    logInfo(
      "dev:all",
      "Notice: apps/api/.env.local (or .env) not found. API & worker will run with local defaults (SQLite: apps/api/data/vpay.sqlite, VPAY_ORIGIN: http://localhost:3000).",
    );
    logInfo(
      "dev:all",
      "Tip: Copy apps/api/.env.example to apps/api/.env.local and fill DATABASE_URL / secrets to enable Neon PostgreSQL and Testnet escrow.",
    );
  } else {
    const dbMode = apiEnvInfo.env.DATABASE_URL?.trim()
      ? "PostgreSQL (DATABASE_URL)"
      : `SQLite (${apiEnvInfo.env.VPAY_DB || "./data/vpay.sqlite"})`;
    logInfo(
      "dev:all",
      `Loaded API env files: ${apiEnvInfo.foundFiles.join(", ")} | Database: ${dbMode}`,
    );
  }

  const optionalApiVars = [
    ["VPAY_WORKER_SECRET", "POST /api/v1/worker/tick auth"],
    ["VPAY_LOGISTICS_SECRET", "POST /api/v1/logistics/webhook HMAC"],
    ["VPAY_ADMIN_ADDRESS", "Admin role & contract verification"],
    ["VPAY_COORDINATOR_SECRET", "Coordinator signing & worker reconciliation"],
  ];

  const missingApiVars = optionalApiVars.filter(
    ([key]) => !apiEnvInfo.env[key] || !String(apiEnvInfo.env[key]).trim(),
  );
  if (
    !apiEnvInfo.env.SOROBAN_ESCROW_CONTRACT_ID?.trim() &&
    !apiEnvInfo.env.SOROBAN_ESCROW_CONTRACT_ID_USDC?.trim() &&
    !apiEnvInfo.env.VPAY_ESCROW_CONTRACTS?.trim()
  ) {
    missingApiVars.unshift([
      "SOROBAN_ESCROW_CONTRACT_ID_USDC / SOROBAN_ESCROW_CONTRACT_ID / VPAY_ESCROW_CONTRACTS",
      "Soroban Testnet contract calls",
    ]);
  }
  if (missingApiVars.length > 0) {
    logInfo(
      "dev:all",
      `Unset API env vars (local API/UI still run; specific features disabled): ${missingApiVars.map(([k]) => k).join(", ")}`,
    );
  }

  if (webEnvInfo.foundFiles.length === 0) {
    logInfo(
      "dev:all",
      `Notice: apps/web/.env.local not found; using default VPAY_API_ORIGIN=${API_ORIGIN}.`,
    );
  }
}

function canConnectPort(port, host) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    socket.setTimeout(500);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function isPortInUse(port) {
  const [v4, v6] = await Promise.all([
    canConnectPort(port, "127.0.0.1"),
    canConnectPort(port, "::1"),
  ]);
  return v4 || v6;
}

function spawnNpmService(name, npmArgs, extraEnv = {}) {
  const command = isWindows ? process.env.ComSpec || "cmd.exe" : "npm";
  const args = isWindows ? ["/d", "/s", "/c", "npm", ...npmArgs] : npmArgs;

  const child = spawn(command, args, {
    cwd: rootDir,
    env: { ...process.env, ...extraEnv },
    // Keep npm's cmd.exe wrappers from exiting on the launcher's Ctrl+C.
    detached: true,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const attachReader = (stream, writer) => {
    if (!stream) return;
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    rl.on("line", (line) => {
      writer(`${formatTag(name)} ${line}\n`);
    });
  };

  attachReader(child.stdout, (msg) => process.stdout.write(msg));
  attachReader(child.stderr, (msg) => process.stderr.write(msg));

  return child;
}

function killProcessTreeSync(child) {
  if (!child || !child.pid || child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  if (isWindows) {
    const result = spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
    if (result.status !== 0) {
      logError("dev:all", `Could not stop the Windows process tree for PID ${child.pid}.`);
    }
    return;
  }
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore already-exited child
    }
  }
}

async function killProcessTree(child) {
  if (!child || !child.pid || child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  if (isWindows) {
    killProcessTreeSync(child);
    return;
  }

  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      return;
    }
  }

  const exited = await Promise.race([
    new Promise((resolve) => child.once("close", () => resolve(true))),
    delay(3000).then(() => false),
  ]);

  if (!exited) {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
  }
}

async function waitForHttpOk(url, timeoutMs, shouldAbort) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (shouldAbort()) return false;
    try {
      const res = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) return true;
    } catch {
      // Service is still starting up
    }
    await delay(500);
  }
  return false;
}

const activeChildren = new Map();
let shuttingDown = false;
let windowsJobActive = false;

async function shutdown(exitCode = 0, reason = null) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (reason) {
    logInfo("dev:all", reason);
  }
  const children = [...activeChildren.values()];
  activeChildren.clear();
  if (!windowsJobActive) {
    await Promise.all(children.map((child) => killProcessTree(child)));
  }
  process.exit(exitCode);
}

process.on("SIGINT", () => {
  void shutdown(0, "Received SIGINT, stopping services...");
});
process.on("SIGTERM", () => {
  void shutdown(0, "Received SIGTERM, stopping services...");
});
if (isWindows) {
  process.on("SIGBREAK", () => {
    void shutdown(0, "Received SIGBREAK, stopping services...");
  });
}
process.on("SIGHUP", () => {
  void shutdown(0, "Received SIGHUP, stopping services...");
});
process.on("exit", () => {
  if (windowsJobActive) return;
  for (const child of activeChildren.values()) {
    killProcessTreeSync(child);
  }
});

async function main() {
  inspectEnvironment();

  const [apiBusy, webBusy] = await Promise.all([
    isPortInUse(API_PORT),
    isPortInUse(WEB_PORT),
  ]);
  if (apiBusy || webBusy) {
    const busyPorts = [
      apiBusy ? `${API_PORT} (API)` : null,
      webBusy ? `${WEB_PORT} (Web)` : null,
    ].filter(Boolean);
    logError(
      "dev:all",
      `Port(s) already in use: ${busyPorts.join(", ")}. Stop the existing process(es) before running npm run dev:all.`,
    );
    process.exit(1);
  }

  if (isWindows) {
    windowsJobActive = enableWindowsJobCleanup();
    if (!windowsJobActive) {
      logError("dev:all", "Windows job setup failed. Falling back to taskkill on shutdown.");
    }
  }

  logInfo("dev:all", `Starting API on http://localhost:${API_PORT}...`);
  const apiChild = spawnNpmService("api", ["--workspace=apps/api", "run", "start:dev"]);
  activeChildren.set("api", apiChild);

  let apiExited = false;
  apiChild.once("exit", (code, signal) => {
    apiExited = true;
    activeChildren.delete("api");
    if (!shuttingDown) {
      logError(
        "dev:all",
        `[api] exited unexpectedly (code=${code ?? "null"}, signal=${signal ?? "none"}). Stopping all services...`,
      );
      void shutdown(typeof code === "number" && code !== 0 ? code : 1);
    }
  });

  const apiReady = await waitForHttpOk(
    HEALTH_URL,
    API_READY_TIMEOUT_MS,
    () => shuttingDown || apiExited,
  );
  if (shuttingDown || apiExited) return;
  if (!apiReady) {
    logError(
      "dev:all",
      `API did not become healthy at ${HEALTH_URL} within ${API_READY_TIMEOUT_MS / 1000}s.`,
    );
    await shutdown(1);
    return;
  }

  logInfo(
    "dev:all",
    `API healthy (${HEALTH_URL}). Starting worker and web on http://localhost:${WEB_PORT}...`,
  );

  let workerRetries = 0;
  function startWorker() {
    if (shuttingDown) return;
    const workerChild = spawnNpmService("worker", ["--workspace=apps/api", "run", "worker"]);
    activeChildren.set("worker", workerChild);

    const startedAt = Date.now();
    workerChild.once("exit", async (code, signal) => {
      activeChildren.delete("worker");
      if (shuttingDown) return;

      // Reset backoff counter if worker stayed healthy for at least 30s.
      if (Date.now() - startedAt > 30_000) workerRetries = 0;

      if (workerRetries < WORKER_RETRY_DELAYS_MS.length) {
        const waitMs = WORKER_RETRY_DELAYS_MS[workerRetries++];
        logError(
          "dev:all",
          `[worker] exited (code=${code ?? "null"}, signal=${signal ?? "none"}). Retrying in ${waitMs / 1000}s (${workerRetries}/${WORKER_RETRY_DELAYS_MS.length})...`,
        );
        await delay(waitMs);
        if (!shuttingDown) startWorker();
      } else {
        logError(
          "dev:all",
          `[worker] failed after ${WORKER_RETRY_DELAYS_MS.length} retries. Stopping worker restart loop (API and Web remain running).`,
        );
      }
    });
  }

  startWorker();

  const webChild = spawnNpmService(
    "web",
    [
      "--workspace=apps/web",
      "run",
      "dev",
      "--",
      "-p",
      String(WEB_PORT),
    ],
    { VPAY_API_ORIGIN: API_ORIGIN },
  );
  activeChildren.set("web", webChild);

  let webExited = false;
  webChild.once("exit", (code, signal) => {
    webExited = true;
    activeChildren.delete("web");
    if (!shuttingDown) {
      logError(
        "dev:all",
        `[web] exited unexpectedly (code=${code ?? "null"}, signal=${signal ?? "none"}). Stopping all services...`,
      );
      void shutdown(typeof code === "number" && code !== 0 ? code : 1);
    }
  });

  const webReady = await waitForHttpOk(
    `${WEB_URL}/api/v1/health`,
    WEB_READY_TIMEOUT_MS,
    () => shuttingDown || webExited,
  );
  if (shuttingDown || webExited) return;

  if (webReady) {
    logInfo(
      "dev:all",
      `All services running! Web: http://localhost:${WEB_PORT} | API: http://localhost:${API_PORT}/api/v1/health`,
    );
  } else {
    logInfo(
      "dev:all",
      `Web is taking longer than ${WEB_READY_TIMEOUT_MS / 1000}s to respond at ${WEB_URL}/api/v1/health; still running.`,
    );
  }
}

main().catch((err) => {
  logError("dev:all", err?.stack || String(err));
  void shutdown(1);
});
