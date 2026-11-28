// Run alongside the Next process against the same persistent SQLite volume.
import env from "@next/env";
import { setTimeout } from "node:timers/promises";
import { tick } from "./lib/worker.mjs";
env.loadEnvConfig(process.cwd());
console.log("VPay worker started (polling every 10s)");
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
