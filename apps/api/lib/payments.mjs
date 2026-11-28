import { amount, digest, insist, now, publicKey, string } from "./common.mjs";
import { privileged } from "./accounts.mjs";
import { all, atomic, log, one, run, alert } from "./db.mjs";
import { access, deal } from "./deals.mjs";
import { stellar } from "./stellar.mjs";

const phases = [
  null,
  "Funded",
  "Shipped",
  "Inspecting",
  "Disputed",
  "ReturnRequired",
  "ReturnInspect",
  "ReturnDisputed",
  "Released",
  "Refunded",
  "Split",
  "CancelPending",
];
function checkCommand(user, d, action, b) {
  const actor = user.address,
    buyer = actor === d.buyer,
    seller = actor === d.seller;
  const phase = (...values) =>
    insist(values.includes(d.phase), 409, "Trạng thái giao dịch đã thay đổi");
  switch (action) {
    case "fund":
      phase("Reserved", "Processing");
      insist(!user.disabled && buyer, 403, "Cần người mua đang giữ chỗ");
      insist(
        d.reserved_until > now() &&
          b.hash === d.hash &&
          b.version === d.version,
        409,
        "Giữ chỗ hoặc điều khoản không hợp lệ",
      );
      return {};
    case "request_cancel":
      phase("Funded");
      insist(buyer, 403, "Cần người mua");
      return {};
    case "release":
      phase("Inspecting", "ReturnInspect");
      insist(
        d.phase === "Inspecting" ? buyer : seller,
        403,
        "Cần bên nhận kiện",
      );
      insist(
        b.confirm === true,
        400,
        "Cần xác nhận quyết toán không thể đảo ngược",
      );
      return { early: true };
    case "dispute": {
      phase(
        "Funded",
        "CancelPending",
        "Shipped",
        "Inspecting",
        "ReturnRequired",
        "ReturnInspect",
      );
      insist(buyer || seller, 403, "Cần bên tham gia");
      if (d.phase === "ReturnInspect")
        insist(seller, 403, "Cần người bán kiểm tra hàng hoàn");
      if (["Inspecting", "ReturnInspect"].includes(d.phase))
        insist(now() < d.deadline, 409, "Đã hết thời gian hậu kiểm");
      if (d.phase === "ReturnRequired")
        insist(now() >= d.deadline, 409, "Chưa hết thời hạn trả hàng");
      const data = {
        who: actor,
        reason: string(b.reason),
        request: string(b.request),
        revision: d.revision,
      };
      return { ...data, digest: digest(JSON.stringify([d.id, data])) };
    }
    case "assign": {
      privileged(user, true);
      phase("Disputed", "ReturnDisputed");
      publicKey(b.resolver);
      const target = one("SELECT * FROM users WHERE address=?", b.resolver);
      insist(
        target?.resolver &&
          !target.disabled &&
          ![actor, d.buyer, d.seller].includes(b.resolver),
        409,
        "Người phân xử không hợp lệ",
      );
      return { resolver: b.resolver };
    }
    case "decide": {
      privileged(user, false);
      phase("Disputed", "ReturnDisputed");
      insist(d.assigned === actor, 403, "Cần người phân xử được phân công");
      insist(
        !one(
          "SELECT 1 FROM events WHERE deal=? AND actor=? AND kind='DeclineAssignment' AND json_extract(body,'$.revision')=?",
          d.id,
          actor,
          d.revision,
        ),
        409,
        "Hồ sơ đang chờ phân công lại",
      );
      const data = {
        rationale: string(b.rationale),
        buyerShare: amount(b.buyerShare, 0n),
        needsReturn: b.needsReturn,
        revision: b.revision,
      };
      insist(
        typeof data.needsReturn === "boolean" &&
          b.revision === d.revision &&
          BigInt(data.buyerShare) <= BigInt(d.terms.amount),
        409,
        "Phân bổ hoặc phiên bản không hợp lệ",
      );
      return { ...data, digest: digest(JSON.stringify([d.id, data])) };
    }
    default:
      insist(false, 400, "Thao tác không hợp lệ");
  }
}

function existing(d, actor, action, data) {
  const pending = one(
    "SELECT * FROM intents WHERE deal=? AND actor=? AND action=? AND revision=? AND version=? AND status IN ('Prepared','Submitted','RecoveryRequired') ORDER BY created DESC LIMIT 1",
    d.id,
    actor,
    action,
    d.revision,
    d.version,
  );
  if (pending)
    insist(
      pending.payload === JSON.stringify(data),
      409,
      "Đang chờ đối soát lệnh trước",
    );
  return pending;
}
function view(intent) {
  return {
    hash: intent.hash,
    xdr: intent.status === "Prepared" ? intent.xdr : undefined,
    status: intent.status,
    expires: intent.expires,
  };
}
async function build(d, actor, action, data, chain, validate) {
  const prev = existing(d, actor, action, data);
  if (prev) return view(prev);
  const tx = await chain.prepare(d, actor, action, data);
  return atomic(() => {
    const current = deal(d.id);
    insist(
      current.revision === d.revision &&
        current.version === d.version &&
        current.buyer === d.buyer &&
        current.phase === d.phase &&
        current.reserved_until === d.reserved_until,
      409,
      "Giao dịch đã thay đổi",
    );
    validate?.(current);
    const raced = existing(d, actor, action, data);
    if (raced) return view(raced);
    const state = tx.signed ? "Submitted" : "Prepared";
    run(
      "INSERT INTO intents VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      tx.hash,
      d.id,
      actor,
      action,
      d.revision,
      d.version,
      tx.xdr,
      tx.signed,
      state,
      tx.expires,
      now(),
      JSON.stringify(data),
    );
    if (action === "fund")
      run(
        "UPDATE deals SET phase='Processing',contract=?,next_check=0 WHERE id=?",
        chain.contractId,
        d.id,
      );
    log(d.id, actor, "IntentCreated", { hash: tx.hash, action, status: state });
    return view({ ...tx, status: state });
  });
}
export async function prepare(user, id, b, provider = stellar) {
  const d = deal(id);
  access(user, d);
  const action = string(b.action, 32),
    data = checkCommand(user, d, action, b),
    chain = await provider();
  insist(
    !d.contract || d.contract === chain.contractId,
    503,
    "Sai contract đang đối soát",
  );
  return build(d, user.address, action, data, chain, (current) =>
    checkCommand(
      {
        ...user,
        ...one(
          "SELECT disabled,resolver FROM users WHERE address=?",
          user.address,
        ),
      },
      current,
      action,
      b,
    ),
  );
}
export async function automatic(d, action, data, chain) {
  insist(d.contract === chain.contractId, 503, "Sai contract đang đối soát");
  return build(d, chain.operator, action, data, chain);
}
export async function submit(user, id, b, provider = stellar) {
  const row = one(
    "SELECT * FROM intents WHERE hash=? AND deal=?",
    string(b.hash, 64),
    id,
  );
  insist(row && row.actor === user.address, 403, "Không có quyền gửi lệnh");
  const chain = await provider();
  insist(
    deal(id).contract === chain.contractId,
    503,
    "Sai contract đang đối soát",
  );
  if (row.status !== "Prepared") return view(row);
  insist(row.expires >= now(), 409, "Lệnh đã hết hạn, cần đối soát");
  const xdr = string(b.signedXdr, 60000);
  chain.verify(xdr, row);
  run(
    "UPDATE intents SET signed=?,status='Submitted' WHERE hash=? AND status='Prepared'",
    xdr,
    row.hash,
  );
  // The signed envelope is durable before the first network side effect.
  try {
    await chain.send(xdr);
  } catch {
    /* Poll by hash even if submission timed out. */
  }
  return { hash: row.hash, status: "Submitted" };
}
export function applyState(d, state) {
  const s = state.escrow,
    o = s.offer,
    phase = phases[s.phase];
  insist(
    phase &&
      o.buyer === d.buyer &&
      o.seller === d.seller &&
      String(o.amount) === d.terms.amount &&
      Buffer.from(o.terms).toString("hex") === d.hash &&
      Number(o.inspection) === d.terms.inspection &&
      Number(o.ship_window) === d.terms.ship_window &&
      Number(o.return_window) === d.terms.return_window &&
      Number(o.fund_until) === d.reserved_until,
    409,
    "Trạng thái Stellar khác điều khoản đã chấp nhận",
  );
  if (s.revision <= d.revision) return;
  run(
    "UPDATE deals SET phase=?,revision=?,deadline=?,assigned=?,buyer_share=?,chain_since=?,invite=NULL WHERE id=?",
    phase,
    s.revision,
    Number(s.deadline),
    s.resolver ?? null,
    String(s.buyer_share),
    Number(s.since),
    d.id,
  );
  run(
    "UPDATE alerts SET state='Closed' WHERE deal=? AND revision<?",
    d.id,
    s.revision,
  );
  log(d.id, "stellar", "EscrowConfirmed", {
    phase,
    revision: s.revision,
    ledger: state.ledger,
    buyerShare: String(s.buyer_share),
    deadline: Number(s.deadline),
    caseHash: s.case_hash ? Buffer.from(s.case_hash).toString("hex") : null,
    decisionHash: s.decision ? Buffer.from(s.decision).toString("hex") : null,
  });
}
export async function reconcile(id, chain) {
  const initial = deal(id);
  insist(
    initial.contract === chain.contractId,
    503,
    "Sai contract đang đối soát",
  );
  const rows = all(
    "SELECT * FROM intents WHERE deal=? AND status IN ('Prepared','Submitted','RecoveryRequired') ORDER BY created",
    id,
  );
  if (
    initial.phase === "Processing" &&
    !rows.some((r) => r.action === "fund")
  ) {
    const anchor = one(
      "SELECT * FROM intents WHERE deal=? AND action='fund' ORDER BY created DESC LIMIT 1",
      id,
    );
    if (anchor) rows.push(anchor);
  }
  const results = [];
  for (const row of rows) {
    const result = await chain
      .status(row.hash)
      .catch(() => ({ status: "UNKNOWN" }));
    results.push([row, result]);
    if (row.signed && result.status === "NOT_FOUND" && row.expires >= now())
      await chain.send(row.signed).catch(() => {});
  }
  const state = await chain.state(id);
  const cutoffProof = results.find(
    ([r, res]) =>
      r.action === "fund" &&
      Number(res.latestLedgerCloseTime) >= initial.reserved_until &&
      state.ledger >= res.latestLedger,
  );
  const expiredAndAbsent =
    initial.phase === "Processing" &&
    !state.escrow &&
    cutoffProof &&
    (await chain
      .absentAfter(id, cutoffProof[1].latestLedger)
      .catch(() => false));
  let receipts = [];
  if (
    state.modified &&
    state.escrow &&
    !one(
      "SELECT 1 FROM chain_receipts WHERE deal=? AND revision=?",
      id,
      state.escrow.revision,
    )
  ) {
    const last = one(
      "SELECT max(ledger) AS ledger FROM chain_receipts WHERE deal=?",
      id,
    ).ledger;
    // Bound event backfill to a recent window. Ledger state remains readable beyond RPC history.
    const start = Math.max(
      1,
      last || state.modified - 1000,
      state.modified - 9000,
    );
    receipts = await chain.receipts(id, start, state.modified).catch(() => []);
    if (!receipts.some((r) => r.revision === state.escrow.revision))
      receipts = await chain
        .receipts(id, state.modified, state.modified)
        .catch(() => receipts);
  }
  atomic(() => {
    const d = deal(id);
    if (
      d.contract !== initial.contract ||
      d.version !== initial.version ||
      d.buyer !== initial.buyer ||
      d.reserved_until !== initial.reserved_until
    )
      return;
    if (state.escrow) {
      applyState(d, state);
      for (const r of receipts) {
        if (phases[r.phase] && r.revision <= state.escrow.revision)
          run(
            "INSERT OR IGNORE INTO chain_receipts VALUES(?,?,?,?,?,?)",
            id,
            r.revision,
            phases[r.phase],
            r.hash,
            r.ledger,
            r.at,
          );
      }
      if (
        state.modified &&
        !receipts.length &&
        !one(
          "SELECT 1 FROM chain_receipts WHERE deal=? AND revision=?",
          id,
          state.escrow.revision,
        )
      )
        alert(deal(id), "ReceiptBackfillRequired");
    }
    for (const [r, res] of results) {
      let status =
        res.status === "SUCCESS"
          ? "Confirmed"
          : res.status === "FAILED"
            ? "Failed"
            : null;
      const time = Number(res.latestLedgerCloseTime);
      if (
        !status &&
        res.status === "NOT_FOUND" &&
        state.ledger >= res.latestLedger &&
        time > r.expires
      ) {
        status =
          Number(res.oldestLedgerCloseTime) <= r.created
            ? "Expired"
            : "RecoveryRequired";
      }
      if (
        !status ||
        status === r.status ||
        (res.ledger && state.ledger < res.ledger)
      )
        continue;
      const updated = run(
        "UPDATE intents SET status=? WHERE hash=? AND status IN ('Prepared','Submitted','RecoveryRequired') AND status!=?",
        status,
        r.hash,
        status,
      );
      if (updated.changes)
        log(id, r.actor, "Intent" + status, {
          action: r.action,
          hash: r.hash,
          ...(status === "Confirmed" ? JSON.parse(r.payload) : {}),
        });
    }
    if (!state.escrow && d.phase === "Processing") {
      // An auth entry may be used in another envelope until the offer expires.
      // Confirm absence through the contract after that cutoff, including archive handling.
      if (
        expiredAndAbsent &&
        !one(
          "SELECT hash FROM intents WHERE deal=? AND action='fund' AND status='Confirmed'",
          id,
        )
      ) {
        run(
          "UPDATE intents SET status='Expired' WHERE deal=? AND action='fund' AND status IN ('Prepared','Submitted','RecoveryRequired')",
          id,
        );
        run(
          "UPDATE deals SET buyer=NULL,reserved_until=NULL,phase='AwaitingBuyer',contract=NULL WHERE id=? AND phase='Processing'",
          id,
        );
        log(id, "system", "ReservationReconciled");
      }
    } else if (!state.escrow && d.revision > 0) alert(d, "RestoreOrReconcile");
    if (
      !state.escrow &&
      d.phase === "Processing" &&
      !expiredAndAbsent &&
      now() >= d.reserved_until + d.terms.review
    )
      alert(d, "FundingRecoveryRequired");
    run("UPDATE deals SET checked=? WHERE id=?", now(), id);
  });
  return state;
}
