// Run alongside the Next process against the configured database (PostgreSQL/Neon or SQLite).
import env from "@next/env";
import { dirname } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { closeDb, initDb, isPostgres } from "./lib/db.mjs";
import { tick } from "./lib/worker.mjs";

env.loadEnvConfig(dirname(fileURLToPath(import.meta.url)));
await initDb();
console.log(
  `VPay worker started (${isPostgres() ? "PostgreSQL" : "SQLite"}, polling every 10s)`,
);

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  await closeDb().catch(() => {});
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

for (;;) {
  try {
    const processed = await tick();
    if (processed.length > 0) {
      console.log(
        `Processed ${processed.length} deal(s): ${processed.map((item) => `${item.id}:${item.state}`).join(", ")}`,
      );
    }
  } catch (error) {
    console.error(
      "VPay worker could not complete its cycle:",
      error instanceof Error ? error.message : String(error),
    );
  }
  await setTimeout(10000);
}
