import {
  challenge,
  cookie,
  login,
  manageUser,
  origin,
  privileged,
  session,
  admin,
} from "./accounts.mjs";
import { ApiError, equal, insist, jsonBody, now, string } from "./common.mjs";
import { all, atomic, log, one, run } from "./db.mjs";
import {
  accept,
  access,
  create,
  currentPolicy,
  dashboard,
  deal,
  details,
  edit,
  file,
  list,
  note,
  offeredTerms,
  policyUpdate,
  preview,
  readFile,
} from "./deals.mjs";
import { carrier, label } from "./logistics.mjs";
import { prepare, reconcile, submit } from "./payments.mjs";
import { stellar } from "./stellar.mjs";
import { tick } from "./worker.mjs";

const json = (obj, status = 200, headers = {}) =>
  Response.json(obj, {
    status,
    headers: { "Cache-Control": "private, no-store", ...headers },
  });
export async function handle(req, rawPath = []) {
  const path = (Array.isArray(rawPath) ? rawPath : rawPath ? [rawPath] : []).filter(Boolean);
  let actor = "guest",
    auditDeal = null;
  try {
    const post = req.method === "POST",
      getLike = req.method === "GET" || req.method === "HEAD",
      url = new URL(req.url);
    insist(post || getLike, 405, "Phương thức không hợp lệ");
    const key = path.join("/");
    if (getLike && key === "")
      return json({
        service: "VPay",
        version: "v1",
        network: "TESTNET",
        health: "/api/v1/health",
      });
    if (getLike && key === "health")
      return json({
        service: "VPay",
        network: "TESTNET",
        logistics: "simulated",
        storage: one("SELECT 1 AS ok").ok,
      });
    if (post && key === "worker/tick") {
      const token = process.env.VPAY_WORKER_SECRET;
      insist(
        token?.length >= 32 &&
          equal(req.headers.get("authorization"), "Bearer " + token),
        401,
        "Sai thông tin worker",
      );
      return json({ processed: await tick() });
    }
    if (post && key === "logistics/webhook")
      return json(carrier(await jsonBody(req), req.headers), 202);
    if (post && req.headers.has("origin"))
      insist(
        req.headers.get("origin") === origin(),
        403,
        "Nguồn yêu cầu không hợp lệ",
      );
    if (!post && path[0] === "invites" && path.length === 2)
      return json(preview(path[1]));
    if (!post && key === "policy")
      return json({
        network: "TESTNET",
        asset: "XLM",
        fee: "0",
        demo: true,
        ...currentPolicy(),
      });
    const b = post
      ? await jsonBody(req, path[2] === "evidence" ? 7100000 : 65536)
      : {};
    if (post && key === "auth/challenge") return json(challenge(b.address));
    if (post && key === "auth/verify") {
      const user = login(b);
      return json({ address: user.address }, 200, {
        "Set-Cookie": cookie(user.token),
      });
    }
    const user = session(req);
    actor = user.address;
    if (post && key === "auth/logout") {
      run("DELETE FROM sessions WHERE hash=?", user.sessionHash);
      return json({ ok: true }, 200, { "Set-Cookie": cookie("") });
    }
    if (post && key === "auth/logout-all") {
      insist(user.authenticated + 600 > now(), 401, "Vui lòng xác thực lại");
      run("DELETE FROM sessions WHERE address=?", actor);
      return json({ ok: true }, 200, { "Set-Cookie": cookie("") });
    }
    if (
      !post &&
      path.length === 3 &&
      path[0] === "invites" &&
      path[2] === "terms"
    )
      return json(offeredTerms(user, path[1]));
    if (key === "me") {
      if (post)
        run(
          "UPDATE users SET name=? WHERE address=?",
          string(b.name, 80),
          actor,
        );
      const profile = one(
        "SELECT address,name,disabled,resolver FROM users WHERE address=?",
        actor,
      );
      return json({ ...profile, admin: admin(actor), network: "TESTNET" });
    }
    if (!post && key === "notifications")
      return json(
        all(
          "SELECT e.* FROM events e JOIN deals d ON e.deal=d.id WHERE (d.seller=? OR d.buyer=?) AND e.scope='parties' ORDER BY e.id DESC LIMIT 200",
          actor,
          actor,
        ),
      );
    if (!post && key === "dashboard") return json(dashboard(actor));
    if (!post && key === "wallet/history")
      return json(
        all(
          "SELECT i.deal,i.hash,i.action,i.status,i.created FROM intents i JOIN deals d ON d.id=i.deal WHERE (d.buyer=? OR d.seller=?) AND i.action IN ('fund','release','cancel','decide') ORDER BY i.created DESC LIMIT 200",
          actor,
          actor,
        ),
      );
    if (!post && key === "wallet") {
      const res = await fetch(
        "https://horizon-testnet.stellar.org/accounts/" + actor,
        { cache: "no-store", signal: AbortSignal.timeout(10000) },
      );
      insist(res.ok || res.status === 404, 503, "Chưa đọc được số dư Stellar");
      const account = res.ok ? await res.json() : null;
      const portfolio = dashboard(actor);
      return json({
        network: "TESTNET",
        asset: "XLM",
        walletBalanceXlm:
          account?.balances.find((b) => b.asset_type === "native")?.balance ??
          "0",
        buyerLockedStroops: portfolio.buyerLockedStroops,
        sellerExpectedStroops: portfolio.sellerExpectedStroops,
      });
    }
    if (key === "transactions")
      return json(
        post
          ? create(user, b)
          : list(
              user,
              url.searchParams.get("role"),
              url.searchParams.get("phase") || "",
              url.searchParams,
            ),
        post ? 201 : 200,
      );
    if (
      post &&
      path.length === 3 &&
      path[0] === "invites" &&
      path[2] === "accept"
    )
      return json(accept(user, path[1], b));
    if (!post && key === "cases") {
      insist(
        !user.disabled && user.resolver && !admin(actor),
        403,
        "Cần người phân xử",
      );
      return json(
        all(
          "SELECT id,phase,deadline,revision FROM deals WHERE assigned=? ORDER BY created DESC",
          actor,
        ),
      );
    }
    if (path[0] === "admin") {
      insist(admin(actor) && !user.disabled, 403, "Cần quản trị viên");
      if (post && key === "admin/users")
        return json(atomic(() => manageUser(user, b)));
      if (post && key === "admin/policy")
        return json(atomic(() => policyUpdate(user, b)));
      if (!post && key === "admin/users")
        return json(
          all(
            "SELECT address,name,resolver,disabled FROM users ORDER BY joined DESC",
          ),
        );
      if (!post && key === "admin/transactions")
        return json(
          all(
            "SELECT id,phase,revision,assigned,deadline,checked FROM deals ORDER BY created DESC",
          ),
        );
      if (!post && key === "admin/alerts")
        return json(all("SELECT * FROM alerts ORDER BY due"));
      if (!post && key === "admin/audit")
        return json(all("SELECT * FROM events ORDER BY id DESC LIMIT 500"));
      if (!post && key === "admin/dashboard")
        return json({
          network: "TESTNET",
          logistics: "simulated",
          totals: all("SELECT phase,count(*) AS n FROM deals GROUP BY phase"),
          alerts: one("SELECT count(*) AS n FROM alerts WHERE state='Open'").n,
        });
      if (post && key === "admin/alerts") {
        privileged(user, true);
        const d = deal(string(b.deal, 64)),
          reason = string(b.reason);
        const kind = string(b.kind, 80);
        const r = run(
          "UPDATE alerts SET owner=?,due=?,state='Escalated' WHERE deal=? AND revision=? AND kind=? AND state!='Closed'",
          actor,
          now() + d.terms.review,
          d.id,
          b.revision,
          kind,
        );
        insist(r.changes, 404, "Không tìm thấy ngoại lệ");
        log(d.id, actor, "Escalated", { kind, reason }, "staff");
        return json({ ok: true });
      }
    }
    if (path[0] === "transactions" && path.length >= 2 && path.length <= 4) {
      const [, id, op, eid] = path;
      auditDeal = id;
      if (!post && !op) return json(details(user, id));
      if (!post && op === "evidence" && eid) return readFile(user, id, eid);
      insist(post && !eid, 404, "Không tìm thấy chức năng");
      if (["terms", "leave", "cancel", "invite"].includes(op))
        return json(edit(user, id, op, b));
      if (op === "prepare") return json(await prepare(user, id, b));
      if (op === "submit") return json(await submit(user, id, b), 202);
      if (op === "reconcile") {
        const d = deal(id);
        access(user, d);
        if (d.contract) await reconcile(id, await stellar());
        return json(details(user, id));
      }
      if (op === "shipment") return json(label(user, id, b), 201);
      if (op === "evidence") return json(file(user, id, b), 201);
      if (op === "notes") return json(note(user, id, b), 201);
    }
    throw new ApiError(404, "Không tìm thấy chức năng");
  } catch (error) {
    if (error instanceof ApiError && error.status === 403)
      log(
        auditDeal,
        actor,
        "Denied",
        { method: req.method, resource: path[0], action: path[2] ?? null },
        "staff",
      );
    return json(
      {
        error:
          error instanceof ApiError
            ? error.message
            : "Dịch vụ chưa thể hoàn tất yêu cầu",
      },
      error instanceof ApiError ? error.status : 503,
    );
  }
}
