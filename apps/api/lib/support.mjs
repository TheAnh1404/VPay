import { randomUUID } from "node:crypto";
import { privileged } from "./accounts.mjs";
import { insist, now, string } from "./common.mjs";
import { access, deal } from "./deals.mjs";
import { all, atomic, log, one, run } from "./db.mjs";

export async function listSupport(user, staff = false) {
  const rows = await all(
    `SELECT id,deal,category,subject,description,status,created,updated
       FROM support_requests ${staff ? "" : "WHERE requester=?"} ORDER BY updated DESC,id LIMIT 100`,
    ...(staff ? [] : [user.accountId ?? user.address]),
  );
  if (rows.length === 0) return rows;
  const ids = rows.map((row) => row.id);
  const updates = await all(
    `SELECT request,id,status,message,at FROM support_updates
       WHERE request IN (${ids.map(() => "?").join(",")}) ORDER BY at DESC,id`,
    ...ids,
  );
  const byRequest = new Map();
  for (const { request, ...update } of updates) {
    const group = byRequest.get(request) ?? [];
    group.push(update);
    byRequest.set(request, group);
  }
  return rows.map((row) => ({ ...row, updates: byRequest.get(row.id) ?? [] }));
}

export async function createSupport(user, body) {
  const requester = user.accountId ?? user.address;
  const requestId = string(body.requestId, 36);
  insist(/^[0-9a-f-]{36}$/.test(requestId), 400, "Mã yêu cầu không hợp lệ");
  const category = string(body.category, 30);
  insist(["ACCOUNT", "TRANSACTION", "RISK"].includes(category), 400, "Chọn loại yêu cầu hỗ trợ");
  const subject = string(body.subject, 120);
  const description = string(body.description, 2000);
  const dealId = body.deal ? string(body.deal, 64) : null;
  if (dealId) access(user, await deal(dealId));
  return atomic(async () => {
    const existing = await one("SELECT requester,deal,category,subject,description FROM support_requests WHERE id=?", requestId);
    if (existing) {
      insist(existing.requester === requester && existing.deal === dealId && existing.category === category &&
        existing.subject === subject && existing.description === description,
        409, "Mã yêu cầu đã được sử dụng");
      return { id: requestId };
    }
    const recent = await one("SELECT count(*) AS n FROM support_requests WHERE requester=? AND created>?", requester, now() - 3600);
    insist(Number(recent.n) < 5, 429, "Bạn đã gửi nhiều yêu cầu. Vui lòng thử lại sau.");
    const time = now();
    await run(
      `INSERT INTO support_requests(id,requester,deal,category,subject,description,created,updated)
       VALUES(?,?,?,?,?,?,?,?)`,
      requestId, requester, dealId, category, subject, description, time, time,
    );
    await log(dealId, requester, "SupportOpened", { request: requestId, category }, "staff");
    return { id: requestId };
  });
}

export async function updateSupport(user, id, body) {
  privileged(user, true);
  const status = string(body.status, 30);
  insist(["IN_PROGRESS", "RESOLVED"].includes(status), 400, "Trạng thái yêu cầu không hợp lệ");
  const message = string(body.message, 2000);
  return atomic(async () => {
    const ticket = await one("SELECT deal,status FROM support_requests WHERE id=?", id);
    insist(ticket, 404, "Không tìm thấy yêu cầu hỗ trợ");
    insist(ticket.status !== "RESOLVED", 409, "Yêu cầu đã được giải quyết");
    const time = now();
    await run("UPDATE support_requests SET status=?,updated=?,assigned=? WHERE id=?", status, time, user.address, id);
    await run("INSERT INTO support_updates(id,request,status,message,at) VALUES(?,?,?,?,?)", randomUUID(), id, status, message, time);
    await log(ticket.deal, user.address, "SupportUpdated", { request: id, status }, "staff");
    return { ok: true };
  });
}
