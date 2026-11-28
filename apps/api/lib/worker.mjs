import { digest, now } from "./common.mjs";
import { alert, all, atomic, one, run } from "./db.mjs";
import { deal, final } from "./deals.mjs";
import { finishCarrier, nextCarrier } from "./logistics.mjs";
import { automatic, reconcile } from "./payments.mjs";
import { stellar } from "./stellar.mjs";

export async function tick(provider = stellar) {
  // Claim a small batch in one SQLite transaction. An interrupted lease expires.
  const ids = atomic(() => {
    run(
      "UPDATE deals SET buyer=NULL,reserved_until=NULL,phase='AwaitingBuyer' WHERE phase='Reserved' AND reserved_until<=?",
      now(),
    );
    const rows = all(
      "SELECT id FROM deals WHERE contract IS NOT NULL AND next_check<=? AND (phase NOT IN ('Released','Refunded','Split') OR EXISTS(SELECT 1 FROM intents WHERE deal=deals.id AND status IN ('Prepared','Submitted','RecoveryRequired'))) ORDER BY next_check,id LIMIT 10",
      now(),
    );
    for (const row of rows)
      run("UPDATE deals SET next_check=? WHERE id=?", now() + 120, row.id);
    return rows;
  });
  const result = [];
  for (const { id } of ids) {
    try {
      const chain = await provider(),
        state = await reconcile(id, chain),
        d = deal(id);
      atomic(() => finishCarrier(id));
      run("UPDATE deals SET next_check=? WHERE id=?", now() + 15, id);
      if (final(d.phase) || !state.escrow) {
        result.push({ id, state: d.phase });
        continue;
      }
      const carrier = atomic(() => nextCarrier(d));
      let command = carrier;
      const overdue =
        ["Funded", "CancelPending", "ReturnRequired"].includes(d.phase) &&
        now() >= d.deadline;
      const transitStalled =
        d.phase === "Shipped" && now() >= d.chain_since + d.terms.review;
      if (!command && (overdue || transitStalled))
        command = {
          action: "incident",
          data: {
            digest: digest(d.id + "/" + d.revision + "/fulfillment-overdue"),
          },
        };
      if (
        !command &&
        ["Inspecting", "ReturnInspect"].includes(d.phase) &&
        now() >= d.deadline
      )
        command = { action: "release", data: { early: false } };
      if (
        !command &&
        state.liveUntil &&
        state.liveUntil - state.ledger < 100000
      )
        command = { action: "maintain", data: {} };
      if (command) {
        const failures = one(
          "SELECT count(*) AS n FROM intents WHERE deal=? AND revision=? AND action=? AND status IN ('Failed','Expired')",
          id,
          d.revision,
          command.action,
        );
        if (failures.n < 3) {
          const intent = await automatic(
            d,
            command.action,
            command.data,
            chain,
          );
          const row = one(
            "SELECT signed,status FROM intents WHERE hash=?",
            intent.hash,
          );
          if (row.signed && row.status === "Submitted")
            await chain.send(row.signed);
        } else alert(d, "ManualRetryRequired");
      }
      const changed =
        one(
          "SELECT max(at) AS at FROM events WHERE deal=? AND kind='EscrowConfirmed'",
          id,
        ).at || d.created;
      if (
        (d.deadline && now() >= d.deadline) ||
        now() >= changed + d.terms.review
      )
        alert(d, "ReviewOverdue", d.assigned || "admin");
      result.push({ id, state: d.phase });
    } catch {
      const d = deal(id);
      alert(d, "ReconciliationRequired");
      run("UPDATE deals SET next_check=? WHERE id=?", now() + 300, id);
      result.push({ id, state: "RecoveryRequired" });
    }
  }
  return result;
}
