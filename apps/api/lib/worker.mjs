import { digest, now } from "./common.mjs";
import { alert, all, atomic, jsonText, log, one, run } from "./db.mjs";
import { deal, final, resolverReviewDue } from "./deals.mjs";
import { finishCarrier, nextCarrier, registerCarrierShipments } from "./logistics.mjs";
import { automatic, reconcile } from "./payments.mjs";
import { coordinatorXlmStatus, juryContract, stellar } from "./stellar.mjs";
import { origin } from "./accounts.mjs";
import { deliverAccountMail, deliverTransactionMail } from "./mail.mjs";
import { processCarrierBookings } from "./carrier-booking.mjs";
import { caseIdToHashHex, processJuryTimeouts } from "./jury.mjs";

async function maintainJuryCases() {
  if (!process.env.SOROBAN_JURY_CONTRACT_ID?.trim()) return [];
  let juryChain;
  try {
    juryChain = await juryContract();
  } catch {
    return [];
  }
  if (typeof juryChain?.getCase !== "function") return [];

  const cases = await all(
    `SELECT DISTINCT c.id
     FROM jury_cases c
     WHERE c.status IN ('Open','Juror_Selection','Voting_Hidden','Tallying','Timeout_Reassign')
        OR EXISTS (
          SELECT 1 FROM jury_assignments a
          WHERE a.case_id=c.id AND a.stake_status='CLAIMABLE'
        )
     ORDER BY c.created_at ASC
     LIMIT 25`,
  );
  if (!cases.length) return [];

  const maintained = [];
  for (const row of cases) {
    try {
      const caseIdHex = caseIdToHashHex(row.id);
      const state = await juryChain.getCase(caseIdHex);
      if (
        state?.caseState &&
        state.liveUntil != null &&
        state.ledger != null &&
        state.liveUntil - state.ledger < 100000
      ) {
        const tx = await juryChain.prepare(
          caseIdHex,
          juryChain.operator,
          "maintain",
          {},
        );
        if (tx?.signed) {
          const sendRes = await juryChain.send(tx.signed);
          if (sendRes?.status !== "ERROR") maintained.push(row.id);
        }
      }
    } catch {
      // Keep per-case TTL maintenance non-fatal across the remaining queue.
    }
  }
  return maintained;
}

async function remindDeadlines() {
  const time = now();
  await atomic(async () => {
    const rows = await all(
      `SELECT id,phase,deadline,CASE WHEN phase='ReturnInspect' THEN seller ELSE buyer END AS recipient
       FROM deals d WHERE phase IN ('Inspecting','ReturnRequired','ReturnInspect')
       AND buyer IS NOT NULL AND deadline>? AND deadline<=? AND NOT EXISTS (
         SELECT 1 FROM events e WHERE e.deal=d.id AND e.kind='DeadlineReminder'
         AND ${jsonText("e.body", "deadline")}=CAST(d.deadline AS TEXT)
         AND ${jsonText("e.body", "phase")}=d.phase
         AND e.actor=CASE WHEN d.phase='ReturnInspect' THEN d.seller ELSE d.buyer END
       ) ORDER BY deadline LIMIT 50`,
      time, time + 86400,
    );
    for (const row of rows)
      await log(row.id, row.recipient, "DeadlineReminder", {
        phase: row.phase, deadline: row.deadline,
      }, "recipient");
  });
}

export async function tick(provider = stellar) {
  if (provider === stellar) {
    const coord = await coordinatorXlmStatus().catch(() => null);
    if (coord?.lowBalance) {
      await log(
        null,
        "system",
        "CoordinatorLowXlm",
        {
          address: coord.address,
          spendableXlmStroops: coord.spendableXlmStroops,
          minRequiredStroops: coord.minRequiredStroops,
        },
        "staff",
      ).catch(() => {});
    }
  }

  // Claim a small batch in one database transaction. An interrupted lease expires.
  const ids = await atomic(async () => {
    const expiredReserved = await all(
      "SELECT id FROM deals WHERE phase='Reserved' AND reserved_until<=?",
      now(),
    );
    for (const r of expiredReserved) {
      await run(
        "UPDATE quotes SET status='Expired' WHERE deal=? AND status='Active'",
        r.id,
      );
      await run(
        "UPDATE deals SET buyer=NULL,reserved_until=NULL,quote_id=NULL,phase='AwaitingBuyer' WHERE id=? AND phase='Reserved' AND reserved_until<=?",
        r.id,
        now(),
      );
    }
    const rows = await all(
      `SELECT id,contract FROM deals WHERE contract IS NOT NULL AND next_check<=?
       AND (phase NOT IN ('Released','Refunded','Split') OR payout_checked_ledger IS NULL
         OR buyer_unclaimed_minor!='0' OR seller_unclaimed_minor!='0'
         OR EXISTS(SELECT 1 FROM intents WHERE deal=deals.id AND status IN ('Prepared','Submitted','RecoveryRequired')))
       ORDER BY next_check,id LIMIT 10`,
      now(),
    );
    for (const row of rows)
      await run("UPDATE deals SET next_check=? WHERE id=?", now() + 120, row.id);
    return rows;
  });
  const result = [];
  for (const { id, contract } of ids) {
    try {
      const chain = await provider(contract),
        state = await reconcile(id, chain),
        d = await deal(id);
      await atomic(() => finishCarrier(id));
      await run("UPDATE deals SET next_check=? WHERE id=?", now() + 15, id);
      if (final(d.phase) || !state.escrow) {
        if (final(d.phase)) await atomic(() => nextCarrier(d));
        if (final(d.phase)) {
          const hasUnclaimed = BigInt(d.buyer_unclaimed_minor ?? "0") > 0n ||
            BigInt(d.seller_unclaimed_minor ?? "0") > 0n;
          if (hasUnclaimed && state.liveUntil && state.liveUntil - state.ledger < 100000) {
            const intent = await automatic(d, "maintain", {}, chain);
            const row = await one("SELECT signed FROM intents WHERE hash=?", intent.hash);
            if (row?.signed) await chain.send(row.signed);
          }
          const hasPending = await one(
            "SELECT 1 FROM intents WHERE deal=? AND status IN ('Prepared','Submitted','RecoveryRequired')",
            id,
          );
          if (!hasPending)
            await run("UPDATE deals SET next_check=? WHERE id=?", now() + (d.payout_checked_ledger ? 300 : 3600), id);
        }
        result.push({ id, state: d.phase });
        continue;
      }
      const carrier = await atomic(() => nextCarrier(d));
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
        const failures = await one(
          "SELECT count(*) AS n FROM intents WHERE deal=? AND revision=? AND action=? AND status IN ('Failed','Expired')",
          id,
          d.revision,
          command.action,
        );
        if (failures.n < 3) {
          const cmdData =
            command.action === "cancel" && Number(state?.escrow?.cancel_at ?? 0) > 0
              ? { ...command.data, at: Number(state.escrow.cancel_at) }
              : command.data;
          const intent = await automatic(
            d,
            command.action,
            cmdData,
            chain,
          );
          const row = await one(
            "SELECT signed,status FROM intents WHERE hash=?",
            intent.hash,
          );
          if (row.signed && row.status === "Submitted") {
            const sendRes = await chain.send(row.signed);
            if (sendRes?.status === "ERROR") {
              const xdrErr = String(sendRes.errorResultXdr || "");
              if (/insufficient|balance/i.test(xdrErr)) {
                await alert(d, "CoordinatorLowXlm");
                await run(
                  "UPDATE intents SET status='RecoveryRequired' WHERE hash=? AND status='Submitted'",
                  intent.hash,
                );
              }
            }
          }
        } else await alert(d, "ManualRetryRequired");
      }
      const changed =
        (
          await one(
            "SELECT max(at) AS at FROM events WHERE deal=? AND kind='EscrowConfirmed'",
            id,
          )
        ).at || d.created;
      const reviewDue = resolverReviewDue(d.phase, changed, d.terms.review);
      if (now() >= (reviewDue ?? changed + d.terms.review) ||
        (d.deadline && now() >= d.deadline))
        await alert(d, "ReviewOverdue", d.assigned || "admin");
      if (reviewDue != null && await one(
        `SELECT 1 FROM events e WHERE e.deal=? AND e.kind='EvidenceRequest'
         AND ${jsonText("e.body", "revision")}=?
         AND CAST(${jsonText("e.body", "due")} AS BIGINT)<=?
         AND NOT EXISTS (SELECT 1 FROM events r WHERE r.deal=e.deal AND r.id>e.id
           AND r.kind IN ('Response','EvidenceAdded') AND r.actor=CASE
             WHEN ${jsonText("e.body", "target")}='buyer' THEN ? ELSE ? END)`,
        id, String(d.revision), now(), d.buyer, d.seller,
      ))
        await alert(d, "EvidenceResponseOverdue", d.assigned || "admin");
      result.push({ id, state: d.phase });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const alertKind = /insufficient.*balance|tx_insufficient_balance/i.test(msg)
        ? "CoordinatorLowXlm"
        : "ReconciliationRequired";
      try {
        const d = await deal(id);
        await alert(d, alertKind);
      } catch {
        await log(
          id,
          "system",
          alertKind,
          { error: msg.slice(0, 200) },
          "staff",
        ).catch(() => {});
      }
      await run(
        "UPDATE deals SET next_check=? WHERE id=?",
        now() + 300,
        id,
      ).catch(() => {});
      result.push({ id, state: "RecoveryRequired" });
    }
  }
  const auxiliary = await Promise.allSettled([
    remindDeadlines(),
    deliverAccountMail(origin()),
    registerCarrierShipments(),
    deliverTransactionMail(origin()),
    processCarrierBookings(),
    processJuryTimeouts(),
    maintainJuryCases(),
  ]);
  const kinds = ["DeadlineReminderRetry", "AccountMailRetry", "CarrierRegistrationRetry", "TransactionMailRetry", "CarrierBookingRetry", "JuryTimeoutRetry", "JuryMaintainRetry"];
  for (const [index, outcome] of auxiliary.entries())
    if (outcome.status === "rejected")
      await log(null, "system", kinds[index], {}, "staff").catch(() => {});
  return result;
}
