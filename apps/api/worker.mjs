// Run alongside the Next process against the configured database (PostgreSQL/Neon or SQLite).
import env from "@next/env";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { closeDb, initDb, isPostgres, one } from "./lib/db.mjs";
import { tick } from "./lib/worker.mjs";

env.loadEnvConfig(dirname(fileURLToPath(import.meta.url)));

const pollMs = Math.max(
  1000,
  Number(process.env.VPAY_WORKER_POLL_MS || 10000) || 10000,
);
const heartbeatFile =
  process.env.VPAY_WORKER_HEARTBEAT_FILE?.trim() ||
  join(tmpdir(), "vpay-worker-heartbeat.json");
const maxStaleMs = Math.max(60000, pollMs * 6);

function writeHeartbeat(extra = {}) {
  try {
    writeFileSync(
      heartbeatFile,
      JSON.stringify({
        ok: true,
        pid: process.pid,
        updatedAt: Date.now(),
        ...extra,
      }),
    );
  } catch {}
}

if (process.argv.includes("--healthcheck")) {
  try {
    const raw = readFileSync(heartbeatFile, "utf8");
    const beat = JSON.parse(raw);
    const ageMs = Date.now() - Number(beat?.updatedAt || 0);
    if (!beat?.ok || !Number.isFinite(ageMs) || ageMs > maxStaleMs) {
      throw new Error("Worker heartbeat stale or unhealthy");
    }
    await initDb();
    const row = await one("SELECT 1 AS ok");
    if (row?.ok !== 1) {
      throw new Error("Worker database check failed");
    }
    await closeDb().catch(() => {});
    process.exit(0);
  } catch (error) {
    console.error(
      "VPay worker healthcheck failed:",
      error instanceof Error ? error.message : String(error),
    );
    await closeDb().catch(() => {});
    process.exit(1);
  }
}

await initDb();
const startedAt = Date.now();
let cycles = 0;
let lastSuccessAt = startedAt;
writeHeartbeat({ startedAt, lastSuccessAt, cycles });
console.log(
  `VPay worker started (${isPostgres() ? "PostgreSQL" : "SQLite"}, polling every ${pollMs}ms)`,
);

let stopping = false;
let inFlightTick = null;
let sleepAbort = null;

const stop = async () => {
  if (stopping) return;
  stopping = true;
  sleepAbort?.abort();
  if (inFlightTick) {
    await Promise.race([
      inFlightTick.catch(() => {}),
      setTimeout(8000).catch(() => {}),
    ]);
  }
  await closeDb().catch(() => {});
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

while (!stopping) {
  try {
    inFlightTick = tick();
    const processed = await inFlightTick;
    inFlightTick = null;
    cycles += 1;
    lastSuccessAt = Date.now();
    writeHeartbeat({ startedAt, lastSuccessAt, cycles });
    if (processed.length > 0) {
      console.log(
        `Processed ${processed.length} deal(s): ${processed.map((item) => `${item.id}:${item.state}`).join(", ")}`,
      );
    }
  } catch (error) {
    inFlightTick = null;
    cycles += 1;
    writeHeartbeat({ ok: true, startedAt, lastSuccessAt, cycles, lastError: true });
    console.error(
      "VPay worker could not complete its cycle:",
      error instanceof Error ? error.message : String(error),
    );
  }
  if (stopping) break;
  sleepAbort = new AbortController();
  try {
    await setTimeout(pollMs, undefined, { signal: sleepAbort.signal });
  } catch {
    break;
  } finally {
    sleepAbort = null;
  }
}
