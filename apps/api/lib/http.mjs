import {
  challenge,
  accountTradingRestricted,
  canAdmin,
  operatorAccounts,
  setAccountTradingRestriction,
  cookie,
  login,
  loginAccount,
  ownsWallet,
  manageUser,
  origin,
  privileged,
  recordPasswordAttempt,
  session,
  registerAccount,
  changeAccountPassword,
  confirmAccountEmailChange,
  requestAccountEmailChange,
  requestAccountVerification,
  requestPasswordReset,
  resetPassword,
  selectWallet,
  walletScope,
  verifyAccountEmail,
} from "./accounts.mjs";
import {
  ApiError,
  digest,
  equal,
  insist,
  integer,
  jsonBody,
  networkName,
  now,
  string,
} from "./common.mjs";
import { all, atomic, isPostgres, log, one, run } from "./db.mjs";
import { adminIdentityChecks, identityStatus, refreshIdentityCheck, startIdentityCheck } from "./identity.mjs";
import { createSupport, listSupport, updateSupport } from "./support.mjs";
import { noticePreferences, queueAdminNoticeMail, sendTestNotificationEmail } from "./mail.mjs";
import {
  archiveNotification,
  getUnreadNotificationCount,
  listMailDeliveries,
  listNotificationInbox,
  listNotificationsSince,
  markAllNotificationsRead,
  markNotificationRead,
  notificationBus,
  recipientKeyForUser,
  sendAdminNotification,
} from "./notifications.mjs";
import { proposeSettlement, respondToProposal, settlementProposals } from "./agreements.mjs";
import { bookCarrier, carrierBookingStatus, quoteCarrier } from "./carrier-booking.mjs";
import {
  accept,
  operationalDeals,
  setReturnDelivery,
  requestTermsChange,
  lockedEscrowTotals,
  transactionReport,
  readInviteProductFile,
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
  pilotFunnel,
  policyUpdate,
  preview,
  readFile,
  recordInviteOpen,
  restoreSellerInvitation,
  sellerInvitation,
} from "./deals.mjs";
import { fetchFxSnapshot, fxConfig } from "./fx.mjs";
import { carrier, label, logisticsMode } from "./logistics.mjs";
import { accountMailEnabled } from "./mail.mjs";
import {
  executeCancelRefund,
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
import {
  acceptInvitation,
  commitVote,
  createJuryCase,
  declineInvitation,
  depositStake,
  engageFeedPost,
  getCourtroom,
  getJurorHistory,
  getJurorProfile,
  getJuryCaseStatus,
  getJuryFeed,
  listJurorInvitations,
  preflightVoteStake,
  prepareClaimReward,
  prepareVoteStake,
  readJuryEvidence,
  revealVoteOrTally,
  setJurorReady,
  submitClaimReward,
  submitVoteStake,
  withdrawStake,
} from "./jury.mjs";

const json = (obj, status = 200, headers = {}) =>
  Response.json(obj, {
    status,
    headers: { "Cache-Control": "private, no-store", ...headers },
  });

const activeSseStreams = new Map();
const MAX_SSE_STREAMS_PER_ACTOR = 10;

const operationalAlertKinds = new Set([
  "CarrierFailed",
  "CarrierConflict",
  "CarrierTimestampConflict",
  "CarrierRegistrationRequired",
  "ConflictingHandover",
  "EvidenceResponseOverdue",
]);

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
        ok: true,
        service: "VPay",
        network: networkName(),
        logistics: logisticsMode(),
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
    if (post && key === "logistics/carrier")
      return json(await carrier(await jsonBody(req), req.headers, "relay"), 202);
    if (post && req.headers.has("origin"))
      insist(
        req.headers.get("origin") === origin(),
        403,
        "Nguồn yêu cầu không hợp lệ",
      );
    if (!post && path[0] === "invites" && path.length === 2)
      return json(await preview(path[1]));
    if (!post && key === "fx") {
      const snap = await fetchFxSnapshot();
      return json({
        vndPerUsdc: snap.fxRateDisplay,
        fxRateNum: snap.fxRateNum,
        fxRateDen: snap.fxRateDen,
        spreadBps: snap.spreadBps,
        sources: snap.sources,
        fetchedAt: snap.fetchedAt,
        mode: snap.mode,
      });
    }
    if (!post && key === "policy") {
      const [policy, stellarInfo, fxSnap] = await Promise.all([
        currentPolicy(),
        stellarPolicyInfo(),
        fetchFxSnapshot().catch(() => null),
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
          ...(fxSnap
            ? {
                vndPerUsdc: fxSnap.fxRateDisplay,
                fxRateNum: fxSnap.fxRateNum,
                fxRateDen: fxSnap.fxRateDen,
                fetchedAt: fxSnap.fetchedAt,
                sources: fxSnap.sources,
              }
            : {}),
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
      const token = await (registering ? registerAccount(b, req) : loginAccount(b, req));
      return json({ ok: true }, registering ? 201 : 200, { "Set-Cookie": cookie(token) });
    }
    if (post && key === "auth/email/verify") return json(await verifyAccountEmail(b));
    if (post && key === "auth/email/change/confirm") return json(await confirmAccountEmailChange(b));
    if (post && key === "auth/password/request") return json(await requestPasswordReset(b, req), 202);
    if (post && key === "auth/password/reset") return json(await resetPassword(b));
    if (post && path[0] === "invites" && path[2] === "opened" && path.length === 3) {
      const identity = await session(req).catch((error) => {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      });
      return json(await recordInviteOpen(path[1], identity), 202);
    }
    const user = await session(req);
    actor = user.address ?? user.accountId;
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
        return json(await challenge(b.address, user.sessionHash));
      }
      return json(await login(b, user));
    }
    if (post && key === "auth/email/request") return json(await requestAccountVerification(user), 202);
    if (post && key === "auth/email/change") return json(await requestAccountEmailChange(user, b), 202);
    if (post && key === "auth/password/change") {
      const token = await changeAccountPassword(user, b);
      return json({ ok: true }, 200, { "Set-Cookie": cookie(token) });
    }
    if (!post && key === "identity") return json(await identityStatus(user));
    if (post && key === "identity/start") return json(await startIdentityCheck(user));
    if (post && key === "identity/refresh") return json(await refreshIdentityCheck(user));
    if (key === "notification-preferences") return json(await noticePreferences(user, post ? b : undefined));
    if (key === "support") return post
      ? json(await createSupport(user, b), 201)
      : json(await listSupport(user));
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
        ...(user.email ? {
          email: user.email,
          emailVerified: Boolean(user.email_verified_at),
          emailDeliveryEnabled: accountMailEnabled(),
        } : {}),
        ...(user.wallets ? { wallets: user.wallets } : {}),
        disabled: user.disabled ?? 0,
        tradingRestricted: await accountTradingRestricted(user),
        resolver: user.resolver ?? 0,
        admin: canAdmin(user),
        network: networkName(),
      });
    }
    if (
      !post &&
      path.length === 3 &&
      path[0] === "invites" &&
      path[2] === "terms"
    )
      return json(await offeredTerms(user, path[1]));
    if (post && path.length === 3 && path[0] === "invites" && path[2] === "terms-request")
      return json(await requestTermsChange(user, path[1], b), 201);
    if (!post && path.length === 4 && path[0] === "invites" && path[2] === "products")
      return await readInviteProductFile(user, path[1], path[3]);
    if (!post && key === "dashboard") return json(await dashboard(user));
    if (!post && key === "seller/report") return json(await transactionReport(user, url.searchParams));
    if (!post && key === "notifications/inbox") {
      return json(await listNotificationInbox(user, url.searchParams));
    }
    if (!post && key === "notifications/unread-count") {
      return json(await getUnreadNotificationCount(user));
    }
    if (!post && key === "notifications/stream") {
      await recordPasswordAttempt(
        digest(`rate:sse:${actor}`),
        20,
        60,
        "Bạn mở quá nhiều kết nối thông báo. Vui lòng thử lại sau.",
      );
      const currentStreams = activeSseStreams.get(actor) ?? 0;
      insist(
        currentStreams < MAX_SSE_STREAMS_PER_ACTOR,
        429,
        "Đã đạt giới hạn kết nối thông báo đồng thời.",
      );
      activeSseStreams.set(actor, currentStreams + 1);
      const encoder = new TextEncoder();
      const recipientKey = recipientKeyForUser(user);
      const walletKeys = (user.wallets ?? (user.address ? [user.address] : [])).map(
        (w) => `notify:wallet:${w}`,
      );
      let cleanup = null;
      const stream = new ReadableStream({
        start(controller) {
          let closed = false;
          let polling = false;
          const streamStartAt = now();
          let lastCreatedAt = streamStartAt;
          const seenIds = new Set();
          const rememberId = (id) => {
            if (!id || seenIds.has(id)) return false;
            seenIds.add(id);
            if (seenIds.size > 500) {
              seenIds.delete(seenIds.values().next().value);
            }
            return true;
          };
          const push = (event, data) => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
            } catch {}
          };
          const onItem = (item) => {
            if (!rememberId(item?.id)) return;
            if (item.createdAt !== undefined && item.createdAt !== null) {
              lastCreatedAt = Math.max(lastCreatedAt, Number(item.createdAt));
            }
            push("notification", item);
          };
          if (recipientKey) notificationBus.on(`notify:${recipientKey}`, onItem);
          for (const wk of walletKeys) notificationBus.on(wk, onItem);
          const ping = setInterval(() => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(`: ping ${now()}\n\n`));
            } catch {}
          }, 25000);
          ping.unref?.();
          const pollDb = setInterval(async () => {
            if (closed || polling) return;
            polling = true;
            try {
              const querySince = Math.max(streamStartAt, lastCreatedAt - 2);
              const items = await listNotificationsSince(user, querySince);
              if (closed) return;
              if (items.length === 0) {
                lastCreatedAt = Math.max(lastCreatedAt, now() - 2);
              } else {
                for (const item of items) {
                  if (rememberId(item.id)) {
                    push("notification", item);
                  }
                  if (item.createdAt !== undefined && item.createdAt !== null) {
                    lastCreatedAt = Math.max(lastCreatedAt, Number(item.createdAt));
                  }
                }
              }
            } catch {
              // Ignore transient DB polling errors so SSE stays alive
            } finally {
              polling = false;
            }
          }, 2000);
          pollDb.unref?.();
          cleanup = () => {
            if (closed) return;
            closed = true;
            const count = activeSseStreams.get(actor) ?? 0;
            if (count <= 1) activeSseStreams.delete(actor);
            else activeSseStreams.set(actor, count - 1);
            clearInterval(ping);
            clearInterval(pollDb);
            if (recipientKey) notificationBus.off(`notify:${recipientKey}`, onItem);
            for (const wk of walletKeys) notificationBus.off(wk, onItem);
            try {
              controller.close();
            } catch {}
          };
          req.signal?.addEventListener("abort", cleanup, { once: true });
          push("ready", { ok: true });
        },
        cancel() {
          cleanup?.();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "private, no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        },
      });
    }
    if (post && key === "notifications/read-all") {
      return json(await markAllNotificationsRead(user, b));
    }
    if (post && key === "notifications/test-email") {
      return json(await sendTestNotificationEmail(user, origin()));
    }
    if (post && path[0] === "notifications" && path.length === 3 && path[2] === "read") {
      return json(await markNotificationRead(user, path[1]));
    }
    if (post && path[0] === "notifications" && path.length === 3 && path[2] === "archive") {
      return json(await archiveNotification(user, path[1]));
    }
    if (!post && (key === "notifications" || key === "wallet/history")) {
      const { where, args } = walletScope(user, "d.seller", "d.buyer");
      const recipient = walletScope(user, "e.actor");
      const sellerScope = walletScope(user, "d.seller");
      return json(await all(
        key === "notifications"
          ? `SELECT e.* FROM events e JOIN deals d ON e.deal=d.id WHERE ${where}
             AND (e.scope='parties' OR (e.scope='recipient' AND ${recipient.where})
                  OR (e.scope='seller' AND ${sellerScope.where})) ORDER BY e.id DESC LIMIT 200`
          : `SELECT i.deal,i.hash,i.action,i.status,i.created FROM intents i JOIN deals d ON d.id=i.deal WHERE ${where} AND i.action IN ('fund','release','cancel','decide','claim') ORDER BY i.created DESC LIMIT 200`,
        ...args,
        ...(key === "notifications" ? [...recipient.args, ...sellerScope.args] : []),
      ));
    }
    if (post && key === "wallet/trustline/prepare") {
      const wallet = selectWallet(user, b.walletAddress);
      insist(!wallet.disabled, 403, "Ví này đang bị hạn chế");
      return json(
        await prepareChangeTrust(
          wallet.address,
          b.assetCode ? string(b.assetCode, 12).toUpperCase() : "USDC",
          b.assetIssuer ? string(b.assetIssuer, 56) : usdcIssuer(),
        ),
      );
    }
    if (post && key === "wallet/trustline/submit") {
      const wallet = selectWallet(user, b.walletAddress);
      insist(!wallet.disabled, 403, "Ví này đang bị hạn chế");
      return json(
        await submitChangeTrust(
          wallet.address,
          string(b.hash, 64),
          string(b.signedXdr, 60000),
        ),
        202,
      );
    }
    if (!post && key === "wallet") {
      const wallet = selectWallet(user, url.searchParams.get("address"));
      const issuer = usdcIssuer();
      const [acct, portfolio, policyInfo] = await Promise.all([
        fetchHorizonAccount(wallet.address, issuer),
        dashboard(user),
        stellarPolicyInfo(),
      ]);
      const xlmTotals = portfolio.totalsByAsset?.XLM;
      const usdcTotals = portfolio.totalsByAsset?.USDC;
      return json({
        address: wallet.address,
        exists: acct.exists,
        network: networkName(),
        asset: policyInfo.asset,
        walletBalanceXlm: minorToDecimal(acct.nativeBalanceStroops),
        walletBalanceXlmStroops: acct.nativeBalanceStroops,
        xlmMinReserveStroops: acct.minReserveStroops,
        xlmSpendableStroops: acct.spendableXlmStroops,
        usdcIssuer: issuer,
        usdcTrustlineExists: acct.usdcTrustline.exists,
        usdcTrustlineAuthorized: acct.usdcTrustline.authorized,
        wrongIssuerUsdcCount: acct.wrongIssuerUsdcCount,
        changeTrustReserveStroops: "5000000",
        estimatedFeeStroops: "1000000",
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
            receivingRoomMinor: acct.usdcTrustline.receivingRoomMinor,
            limitMinor: acct.usdcTrustline.limitMinor,
            buyerLockedMinor: usdcTotals?.buyerLockedMinor ?? "0",
            sellerExpectedMinor: usdcTotals?.sellerExpectedMinor ?? "0",
          },
        },
      });
    }
    if (key === "transactions" || key === "deals") {
      if (post) {
        await recordPasswordAttempt(
          digest(`rate:tx-create:${actor}`),
          30,
          60,
          "Bạn tạo giao dịch quá nhanh. Vui lòng thử lại sau.",
        );
      }
      return json(
        post
          ? await create(selectWallet(user, b.walletAddress), b)
          : await list(
              user,
              url.searchParams.get("role"),
              url.searchParams.get("phase") || "",
              url.searchParams,
            ),
        post ? 201 : 200,
      );
    }
    if (
      post &&
      path.length === 3 &&
      path[0] === "invites" &&
      path[2] === "accept"
    )
      return json(await accept(selectWallet(user, b.walletAddress), path[1], b));
    if (!post && key === "cases") {
      insist(
        !user.disabled && user.resolver && !canAdmin(user),
        403,
        "Cần người phân xử",
      );
      return json(await operationalDeals(actor));
    }
    if (path[0] === "jury") {
      if (!post && key === "jury/profile") return json(await getJurorProfile(user));
      if (post && key === "jury/profile/ready") return json(await setJurorReady(user, b));
      if (post && key === "jury/stake/deposit") return json(await depositStake(user, b));
      if (post && key === "jury/stake/withdraw") return json(await withdrawStake(user, b));
      if (!post && key === "jury/feed") return json(await getJuryFeed(user, url.searchParams));
      if (post && path.length === 4 && path[1] === "feed" && path[3] === "engage")
        return json(await engageFeedPost(user, path[2], b));
      if (post && key === "jury/cases") {
        await recordPasswordAttempt(
          digest(`rate:jury-case:${actor}`),
          15,
          60,
          "Bạn tạo hồ sơ hội đồng quá nhanh. Vui lòng thử lại sau.",
        );
        return json(await createJuryCase(user, b), 201);
      }
      if (!post && path.length === 4 && path[1] === "cases" && path[3] === "status")
        return json(await getJuryCaseStatus(user, path[2]));
      if (!post && path.length === 4 && path[1] === "cases" && path[3] === "courtroom")
        return json(await getCourtroom(user, path[2]));
      if (!post && path.length === 5 && path[1] === "cases" && path[3] === "evidence")
        return await readJuryEvidence(user, path[2], path[4]);
      if (!post && path.length === 5 && path[1] === "cases" && path[3] === "vote" && path[4] === "preflight")
        return json(await preflightVoteStake(user, path[2], url.searchParams.get("walletAddress")));
      if (post && path.length === 5 && path[1] === "cases" && path[3] === "vote" && path[4] === "prepare")
        return json(await prepareVoteStake(user, path[2], b));
      if (post && path.length === 5 && path[1] === "cases" && path[3] === "vote" && path[4] === "submit")
        return json(await submitVoteStake(user, path[2], b));
      if (post && path.length === 5 && path[1] === "cases" && path[3] === "claim" && path[4] === "prepare")
        return json(await prepareClaimReward(user, path[2], b));
      if (post && path.length === 5 && path[1] === "cases" && path[3] === "claim" && path[4] === "submit")
        return json(await submitClaimReward(user, path[2], b));
      if (post && path.length === 4 && path[1] === "cases" && path[3] === "commit-vote")
        return json(await commitVote(user, path[2], b));
      if (post && path.length === 4 && path[1] === "cases" && path[3] === "reveal")
        return json(await revealVoteOrTally(user, path[2], b));
      if (!post && key === "jury/invitations") return json(await listJurorInvitations(user));
      if (post && path.length === 4 && path[1] === "invitations" && path[3] === "accept")
        return json(await acceptInvitation(user, path[2]));
      if (post && path.length === 4 && path[1] === "invitations" && path[3] === "decline")
        return json(await declineInvitation(user, path[2]));
      if (!post && key === "jury/history") return json(await getJurorHistory(user));
      throw new ApiError(404, "Không tìm thấy chức năng hội đồng thẩm phán");
    }
    if (path[0] === "admin") {
      insist(canAdmin(user) && !user.disabled, 403, "Cần quản trị viên");
      if (post && key === "admin/users")
        return json(await atomic(() => manageUser(user, b)));
      if (post && key === "admin/policy")
        return json(await atomic(() => policyUpdate(user, b)));
      if (!post && key === "admin/identity") return json(await adminIdentityChecks());
      if (!post && key === "admin/support") return json(await listSupport(user, true));
      if (!post && key === "admin/report") return json(await transactionReport(null, url.searchParams));
      if (!post && key === "admin/accounts") return json(await operatorAccounts(url.searchParams));
      if (post && path.length === 3 && path[1] === "accounts")
        return json(await setAccountTradingRestriction(user, path[2], b));
      if (post && path.length === 3 && path[1] === "support")
        return json(await updateSupport(user, path[2], b));
      if (!post && key === "admin/users")
        return json(
          await all(
            "SELECT address,name,resolver,disabled FROM users ORDER BY joined DESC",
          ),
        );
      if (!post && key === "admin/transactions") return json(await operationalDeals());
      if (!post && key === "admin/alerts") {
        const alerts = await all("SELECT * FROM alerts ORDER BY due");
        return json(alerts.map((item) => ({
          ...item,
          canClose: item.state === "Escalated" && operationalAlertKinds.has(item.kind),
        })));
      }
      if (!post && key === "admin/audit")
        return json(await all("SELECT * FROM events ORDER BY id DESC LIMIT 500"));
      if (!post && key === "admin/dashboard")
        return json({
          network: networkName(),
          logistics: logisticsMode(),
          totals: await all(
            "SELECT phase,count(*) AS n FROM deals GROUP BY phase",
          ),
          lockedTotals: await lockedEscrowTotals(),
          alerts: (await one("SELECT count(*) AS n FROM alerts WHERE state!='Closed'"))
            .n,
          pilotFunnel: await pilotFunnel(),
        });
      if (!post && key === "admin/notifications/deliveries") {
        return json(await listMailDeliveries());
      }
      if (post && key === "admin/notifications/send") {
        return json(await sendAdminNotification(user, b, queueAdminNoticeMail), 201);
      }
      if (post && key === "admin/alerts") {
        privileged(user, true);
        const d = await deal(string(b.deal, 64)),
          reason = string(b.reason),
          revision = integer(b.revision, 0, 2147483647);
        const kind = string(b.kind, 80);
        const action = b.action ?? "escalate";
        insist(action === "escalate" || action === "close", 400, "Thao tác ngoại lệ không hợp lệ");
        await atomic(async () => {
          if (action === "close") {
            insist(operationalAlertKinds.has(kind), 409, "Cần đối soát trạng thái có thẩm quyền để đóng cảnh báo này");
            const closed = await run(
              "UPDATE alerts SET state='Closed' WHERE deal=? AND revision=? AND kind=? AND owner=? AND state='Escalated'",
              d.id, revision, kind, actor,
            );
            insist(closed.changes, 409, "Cần tiếp nhận ngoại lệ trước khi ghi kết quả");
          } else {
            const received = await run(
              "UPDATE alerts SET owner=?,due=?,state='Escalated' WHERE deal=? AND revision=? AND kind=? AND state!='Closed'",
              actor, now() + d.terms.review, d.id, revision, kind,
            );
            insist(received.changes, 404, "Không tìm thấy ngoại lệ");
          }
          await log(d.id, actor, action === "close" ? "AlertClosed" : "Escalated", { kind, revision, reason }, "staff");
        });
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
      let participant = user;
      if (user.accountId) {
        const d = await deal(id);
        const ownsSeller = ownsWallet(user, d.seller);
        const ownsBuyer = ownsWallet(user, d.buyer);
        let address = ownsSeller ? d.seller : ownsBuyer ? d.buyer : null;
        if (ownsSeller && ownsBuyer) {
          const requested =
            typeof b.walletAddress === "string"
              ? b.walletAddress.trim()
              : url.searchParams.get("walletAddress")?.trim() || "";
          if (requested === d.buyer || requested === d.seller) {
            address = requested;
          }
        }
        insist(ownsWallet(user, address), 403, "Không có quyền xem hồ sơ");
        participant = selectWallet(user, address);
      }
      if (!post && !op) return json(await details(participant, id));
      if (!post && op === "invite" && !eid)
        return json(await sellerInvitation(participant, id));
      if (post && op === "invite" && eid === "restore")
        return json(await restoreSellerInvitation(participant, id, b));
      if (!post && op === "preflight" && !eid)
        return json(await preflightDeal(participant, id));
      if (!post && op === "evidence" && eid) return await readFile(participant, id, eid);
      if (op === "settlement-proposals") {
        if (!post && !eid) return json(await settlementProposals(participant, id));
        if (post && eid) return json(await respondToProposal(participant, id, eid, b));
        if (post) return json(await proposeSettlement(participant, id, b), 201);
      }
      if (!post && op === "carrier-booking" && !eid) return json(await carrierBookingStatus(participant, id));
      insist(post && !eid, 404, "Không tìm thấy chức năng");
      if (op === "quotes") return json(await createQuote(participant, id), 201);
      if (["terms", "leave", "cancel", "invite"].includes(op))
        return json(await edit(participant, id, op, b));
      if (op === "prepare") return json(await prepare(participant, id, b));
      if (op === "submit") return json(await submit(participant, id, b), 202);
      if (op === "reconcile") {
        const d = await deal(id);
        access(participant, d);
        if (d.contract) await reconcile(id, await stellar(d.contract));
        return json(await details(participant, id));
      }
      if (op === "shipment") return json(await label(participant, id, b), 201);
      if (op === "carrier-quote") return json(await quoteCarrier(participant, id, b));
      if (op === "carrier-booking") return json(await bookCarrier(participant, id, b), 202);
      if (op === "return-delivery") return json(await setReturnDelivery(participant, id, b));
      if (op === "evidence") return json(await file(participant, id, b), 201);
      if (op === "notes") {
        const res = await note(participant, id, b);
        if (b?.kind === "CancelResponse" && res.refundQueued) {
          const refund = await executeCancelRefund(id).catch(() => null);
          return json({
            ...res,
            ...(refund ? { refund } : {}),
          }, 201);
        }
        return json(res, 201);
      }
      if (op === "cancel-refund") {
        const reason =
          typeof b?.content === "string" && b.content.trim().length > 0
            ? b.content.trim()
            : "Người bán xác nhận chưa bàn giao và đồng ý hoàn 100% tiền cho người mua";
        const res = await note(participant, id, {
          kind: "CancelResponse",
          handover: false,
          content: reason,
        });
        const refund = res.refundQueued
          ? await executeCancelRefund(id).catch((err) => ({
              executed: false,
              error: err instanceof Error ? err.message : "Chờ worker đối soát hoàn tiền",
            }))
          : null;
        return json({ ...res, refund, deal: await details(participant, id) });
      }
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
        ...(error instanceof ApiError && error.details
          ? { details: error.details }
          : {}),
      },
      error instanceof ApiError ? error.status : 503,
    );
  }
}
