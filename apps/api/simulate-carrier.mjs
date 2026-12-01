import env from "@next/env";
import { createHmac, randomUUID } from "node:crypto";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { closeDb, one } from "./lib/db.mjs";
import { deal } from "./lib/deals.mjs";
import { now } from "./lib/common.mjs";

env.loadEnvConfig(dirname(fileURLToPath(import.meta.url)));
const [id, leg, kind, time, eventId] = process.argv.slice(2);
if (
  !id ||
  !["outbound", "return"].includes(leg) ||
  ![
    "Accepted",
    "InTransit",
    "Delivered",
    "NoHandover",
    "Failed",
    "Lost",
    "Conflict",
  ].includes(kind)
)
  throw new Error(
    "Usage: node simulate-carrier.mjs DEAL outbound|return EVENT [unix-seconds] [event-id]",
  );
const key = process.env.VPAY_LOGISTICS_SECRET;
if (!key || key.length < 32)
  throw new Error("Set VPAY_LOGISTICS_SECRET in the API environment");
try {
  const d = await deal(id),
    s = await one("SELECT * FROM shipments WHERE deal=? AND leg=?", id, leg);
  const event = {
    eventId: eventId || randomUUID(),
    deal: id,
    leg,
    tracking: s?.tracking ?? null,
    binding: s?.binding ?? null,
    sender: leg === "outbound" ? d.seller : d.buyer,
    recipient: leg === "outbound" ? d.buyer : d.seller,
    kind,
    at: time ? Number(time) : now(),
  };
  const timestamp = String(now());
  const signature = createHmac("sha256", key)
    .update(timestamp + "." + JSON.stringify(Object.values(event)))
    .digest("hex");
  const response = await fetch(
    (process.env.VPAY_LOCAL_API || "http://localhost:4000") +
      "/api/v1/logistics/webhook",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-vpay-time": timestamp,
        "x-vpay-signature": signature,
      },
      body: JSON.stringify(event),
    },
  );
  console.log(
    "SIMULATED",
    response.status,
    event.eventId,
    await response.text(),
  );
  if (!response.ok) process.exitCode = 1;
} finally {
  await closeDb();
}
