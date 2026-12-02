import {
  challenge,
  canAdmin,
  cookie,
  login,
  loginAccount,
  manageUser,
  origin,
  privileged,
  session,
  registerAccount,
} from "./accounts.mjs";
import {
  ApiError,
  equal,
  insist,
  jsonBody,
  networkName,
  now,
  string,
} from "./common.mjs";
import { all, atomic, isPostgres, log, one, run } from "./db.mjs";
import {
  accept,
  access,
  create,
  createQuote,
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
import { fxConfig } from "./fx.mjs";
import { carrier, label } from "./logistics.mjs";
import {
  preflightDeal,
  prepare,
  reconcile,
  submit,
} from "./payments.mjs";
import {
  fetchHorizonAccount,
  minorToDecimal,
  prepareChangeTrust,
  stellar,
  stellarPolicyInfo,
  submitChangeTrust,
  usdcIssuer,
} from "./stellar.mjs";
import { tick } from "./worker.mjs";

const json = (obj, status = 200, headers = {}) =>
  Response.json(obj, {
    status,
    headers: { "Cache-Control": "private, no-store", ...headers },
  });

export async function handle(req, rawPath = []) {
  const path = (
    Array.isArray(rawPath) ? rawPath : rawPath ? [rawPath] : []
  ).filter(Boolean);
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
        network: networkName(),
        health: "/api/v1/health",
      });
    if (getLike && key === "health")
      return json({
        service: "VPay",
        network: networkName(),
        logistics: "simulated",
        database: isPostgres() ? "postgresql" : "sqlite",
        storage: (await one("SELECT 1 AS ok")).ok,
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
      return json(await carrier(await jsonBody(req), req.headers), 202);
    if (post && req.headers.has("origin"))
      insist(
        req.headers.get("origin") === origin(),
        403,
        "Nguồn yêu cầu không hợp lệ",
      );
    if (!post && path[0] === "invites" && path.length === 2)
      return json(await preview(path[1]));
    if (!post && key === "policy") {
      const [policy, stellarInfo] = await Promise.all([
        currentPolicy(),
        stellarPolicyInfo(),
      ]);
      const fx = fxConfig();
      return json({
        network: networkName(),
        fee: "0",
        demo: true,
        ...policy,
        ...stellarInfo,
        fx: {
          quoteTtlSeconds: fx.quoteTtlSeconds,
          spreadBps: fx.spreadBps,
          maxSlippageBps: fx.maxSlippageBps,
          mode: fx.mode,
        },
      });
    }
    const b = post
      ? await jsonBody(req, path[2] === "evidence" ? 7100000 : 65536)
      : {};
    if (post && key === "auth/challenge") return json(await challenge(b.address));
    if (post && key === "auth/verify") {
      const user = await login(b);
      return json({ address: user.address }, 200, {
        "Set-Cookie": cookie(user.token),
      });
    }
    if (post && (key === "auth/register" || key === "auth/login")) {
      const registering = key === "auth/register";
      const token = await (registering ? registerAccount(b) : loginAccount(b));
      return json({ ok: true }, registering ? 201 : 200, { "Set-Cookie": cookie(token) });
    }
    const user = await session(req);
    actor = user.address ?? "guest";
    if (post && key === "auth/logout") {
      await run("DELETE FROM sessions WHERE hash=?", user.sessionHash);
      return json({ ok: true }, 200, { "Set-Cookie": cookie("") });
    }
    if (post && key === "auth/logout-all") {
      insist(user.authenticated + 600 > now(), 401, "Vui lòng xác thực lại");
      await run(
        user.accountId ? "DELETE FROM sessions WHERE account_id=?" : "DELETE FROM sessions WHERE address=?",
        user.accountId ?? user.address,
      );
      return json({ ok: true }, 200, { "Set-Cookie": cookie("") });
    }
    if (post && (key === "auth/wallet/challenge" || key === "auth/wallet/verify")) {
      insist(user.accountId, 403, "Vui lòng đăng nhập bằng email để liên kết ví");
      if (key.endsWith("/challenge")) {
        insist(!user.address || user.address === b.address, 409, "Hãy chọn đúng ví đã liên kết với tài khoản VPay này");
        return json(await challenge(b.address, user.sessionHash));
      }
      const linked = await login(b, user);
      return json({ address: linked.address }, 200, { "Set-Cookie": cookie(linked.token) });
    }
    if (key === "me") {
      let name = user.name;
      if (post) {
        name = string(b.name, 80);
        await run(
          user.address ? "UPDATE users SET name=? WHERE address=?" : "UPDATE accounts SET name=? WHERE id=?",
          name, user.address ?? user.accountId,
        );
      }
      return json({
        address: user.address,
        name,
        ...(user.email ? { email: user.email } : {}),
        disabled: user.disabled ?? 0,
        resolver: user.resolver ?? 0,
        admin: canAdmin(user),
        network: networkName(),
      });
    }
    insist(user.address, 403, "Hãy liên kết ví Varial để tiếp tục giao dịch", "WALLET_LINK_REQUIRED");
    if (
      !post &&
      path.length === 3 &&
      path[0] === "invites" &&
      path[2] === "terms"
    )
      return json(await offeredTerms(user, path[1]));
    if (!post && key === "notifications")
      return json(
        await all(
          "SELECT e.* FROM events e JOIN deals d ON e.deal=d.id WHERE (d.seller=? OR d.buyer=?) AND e.scope='parties' ORDER BY e.id DESC LIMIT 200",
          actor,
          actor,
        ),
      );
    if (!post && key === "dashboard") return json(await dashboard(actor));
    if (!post && key === "wallet/history")
      return json(
        await all(
          "SELECT i.deal,i.hash,i.action,i.status,i.created FROM intents i JOIN deals d ON d.id=i.deal WHERE (d.buyer=? OR d.seller=?) AND i.action IN ('fund','release','cancel','decide') ORDER BY i.created DESC LIMIT 200",
          actor,
          actor,
        ),
      );
    if (post && key === "wallet/trustline/prepare") {
      return json(
        await prepareChangeTrust(
          actor,
          b.assetCode ? string(b.assetCode, 12).toUpperCase() : "USDC",
          b.assetIssuer ? string(b.assetIssuer, 56) : usdcIssuer(),
        ),
      );
    }
    if (post && key === "wallet/trustline/submit") {
      return json(
        await submitChangeTrust(
          actor,
          string(b.hash, 64),
          string(b.signedXdr, 60000),
        ),
        202,
      );
    }
    if (!post && key === "wallet") {
      const issuer = usdcIssuer();
      const [acct, portfolio, policyInfo] = await Promise.all([
        fetchHorizonAccount(actor, issuer),
        dashboard(actor),
        stellarPolicyInfo(),
      ]);
      const xlmTotals = portfolio.totalsByAsset?.XLM;
      const usdcTotals = portfolio.totalsByAsset?.USDC;
      return json({
        network: networkName(),
        asset: policyInfo.asset,
        walletBalanceXlm: minorToDecimal(acct.nativeBalanceStroops),
        walletBalanceXlmStroops: acct.nativeBalanceStroops,
        xlmMinReserveStroops: acct.minReserveStroops,
        xlmSpendableStroops: acct.spendableXlmStroops,
        usdcIssuer: issuer,
        usdcTrustlineExists: acct.usdcTrustline.exists,
        usdcTrustlineAuthorized: acct.usdcTrustline.authorized,
        walletBalanceUsdc: minorToDecimal(acct.usdcTrustline.balanceMinor),
        walletBalanceUsdcMinor: acct.usdcTrustline.balanceMinor,
        buyerLockedStroops: portfolio.buyerLockedStroops,
        sellerExpectedStroops: portfolio.sellerExpectedStroops,
        balancesByAsset: {
          XLM: {
            asset: "XLM",
            issuer: null,
            decimals: 7,
            walletMinor: acct.nativeBalanceStroops,
            spendableMinor: acct.spendableXlmStroops,
            minReserveMinor: acct.minReserveStroops,
            buyerLockedMinor: xlmTotals?.buyerLockedMinor ?? "0",
            sellerExpectedMinor: xlmTotals?.sellerExpectedMinor ?? "0",
          },
          USDC: {
            asset: "USDC",
            issuer,
            decimals: 7,
            decimalsDisplay: 7,
            trustlineExists: acct.usdcTrustline.exists,
            trustlineAuthorized: acct.usdcTrustline.authorized,
            walletMinor: acct.usdcTrustline.balanceMinor,
            spendableMinor: acct.usdcTrustline.spendableMinor,
            buyerLockedMinor: usdcTotals?.buyerLockedMinor ?? "0",
            sellerExpectedMinor: usdcTotals?.sellerExpectedMinor ?? "0",
          },
        },
      });
    }
    if (key === "transactions" || key === "deals")
      return json(
        post
          ? await create(user, b)
          : await list(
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
      return json(await accept(user, path[1], b));
    if (!post && key === "cases") {
      insist(
        !user.disabled && user.resolver && !canAdmin(user),
        403,
        "Cần người phân xử",
      );
      return json(
        await all(
          "SELECT id,phase,deadline,revision FROM deals WHERE assigned=? ORDER BY created DESC",
          actor,
        ),
      );
    }
    if (path[0] === "admin") {
      insist(canAdmin(user) && !user.disabled, 403, "Cần quản trị viên");
      if (post && key === "admin/users")
        return json(await atomic(() => manageUser(user, b)));
      if (post && key === "admin/policy")
        return json(await atomic(() => policyUpdate(user, b)));
      if (!post && key === "admin/users")
        return json(
          await all(
            "SELECT address,name,resolver,disabled FROM users ORDER BY joined DESC",
          ),
        );
      if (!post && key === "admin/transactions")
        return json(
          await all(
            "SELECT id,phase,revision,assigned,deadline,checked FROM deals ORDER BY created DESC",
          ),
        );
      if (!post && key === "admin/alerts")
        return json(await all("SELECT * FROM alerts ORDER BY due"));
      if (!post && key === "admin/audit")
        return json(await all("SELECT * FROM events ORDER BY id DESC LIMIT 500"));
      if (!post && key === "admin/dashboard")
        return json({
          network: networkName(),
          logistics: "simulated",
          totals: await all(
            "SELECT phase,count(*) AS n FROM deals GROUP BY phase",
          ),
          alerts: (await one("SELECT count(*) AS n FROM alerts WHERE state='Open'"))
            .n,
        });
      if (post && key === "admin/alerts") {
        privileged(user, true);
        const d = await deal(string(b.deal, 64)),
          reason = string(b.reason);
        const kind = string(b.kind, 80);
        const r = await run(
          "UPDATE alerts SET owner=?,due=?,state='Escalated' WHERE deal=? AND revision=? AND kind=? AND state!='Closed'",
          actor,
          now() + d.terms.review,
          d.id,
          b.revision,
          kind,
        );
        insist(r.changes, 404, "Không tìm thấy ngoại lệ");
        await log(d.id, actor, "Escalated", { kind, reason }, "staff");
        return json({ ok: true });
      }
    }
    if (
      (path[0] === "transactions" || path[0] === "deals") &&
      path.length >= 2 &&
      path.length <= 4
    ) {
      const [, id, op, eid] = path;
      auditDeal = id;
      if (!post && !op) return json(await details(user, id));
      if (!post && op === "preflight" && !eid)
        return json(await preflightDeal(user, id));
      if (!post && op === "evidence" && eid) return await readFile(user, id, eid);
      insist(post && !eid, 404, "Không tìm thấy chức năng");
      if (op === "quotes") return json(await createQuote(user, id), 201);
      if (["terms", "leave", "cancel", "invite"].includes(op))
        return json(await edit(user, id, op, b));
      if (op === "prepare") return json(await prepare(user, id, b));
      if (op === "submit") return json(await submit(user, id, b), 202);
      if (op === "reconcile") {
        const d = await deal(id);
        access(user, d);
        if (d.contract) await reconcile(id, await stellar(d.contract));
        return json(await details(user, id));
      }
      if (op === "shipment") return json(await label(user, id, b), 201);
      if (op === "evidence") return json(await file(user, id, b), 201);
      if (op === "notes") return json(await note(user, id, b), 201);
    }
    throw new ApiError(404, "Không tìm thấy chức năng");
  } catch (error) {
    if (error instanceof ApiError && error.status === 403)
      await log(
        auditDeal,
        actor,
        "Denied",
        { method: req.method, resource: path[0], action: path[2] ?? null },
        "staff",
      ).catch(() => {});
    return json(
      {
        error:
          error instanceof ApiError
            ? error.message
            : "Dịch vụ chưa thể hoàn tất yêu cầu",
        ...(error instanceof ApiError && error.errorCode
          ? { errorCode: error.errorCode }
          : {}),
      },
      error instanceof ApiError ? error.status : 503,
    );
  }
}
