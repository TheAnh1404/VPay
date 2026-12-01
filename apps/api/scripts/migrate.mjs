import env from "@next/env";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { all, closeDb, initDb, isPostgres, one } from "../lib/db.mjs";

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
env.loadEnvConfig(apiDir);

async function main() {
  await initDb();
  const check = await one("SELECT 1 AS ok");
  const policy = await one("SELECT version, body FROM policy ORDER BY version DESC LIMIT 1");
  const tables = isPostgres()
    ? (
        await all(
          "SELECT tablename AS name FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
        )
      ).map((r) => r.name)
    : (
        await all(
          "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
        )
      ).map((r) => r.name);

  console.log(
    JSON.stringify(
      {
        driver: isPostgres() ? "postgresql" : "sqlite",
        ok: check?.ok === 1,
        tablesCount: tables.length,
        tables,
        policyVersion: policy?.version ?? null,
      },
      null,
      2,
    ),
  );
}

try {
  await main();
} finally {
  await closeDb();
}
