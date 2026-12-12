import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { all, one, run } from "./db.mjs";
import { insist, integer, now, secret, string } from "./common.mjs";

export const notificationBus = new EventEmitter();
notificationBus.setMaxListeners(200);

const NOTICE_PHASES = new Set([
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
]);

const PHASE_COPY = {
  Funded: {
    category: "ESCROW",
    priority: "NORMAL",
    title: "Giao dịch đã được ký quỹ",
    message: "Stellar đã xác nhận ký quỹ vào hợp đồng Soroban.",
  },
  Shipped: {
    category: "SHIPPING",
    priority: "NORMAL",
    title: "Người bán đã bàn giao hàng",
    message: "Đơn vị vận chuyển đã xác nhận bàn giao kiện hàng.",
  },
  Inspecting: {
    category: "SHIPPING",
    priority: "NORMAL",
    title: "Đã giao hàng, bắt đầu hậu kiểm",
    message: "Đã xác nhận giao hàng. Thời hạn hậu kiểm đã bắt đầu.",
  },
  Disputed: {
    category: "DISPUTE",
    priority: "HIGH",
    title: "Giao dịch chuyển sang phân xử",
    message: "Giao dịch đã chuyển sang trạng thái tranh chấp và chờ phân xử.",
  },
  ReturnRequired: {
    category: "DISPUTE",
    priority: "HIGH",
    title: "Có yêu cầu gửi trả hàng",
    message: "Đã có yêu cầu gửi trả hàng. Vui lòng theo dõi thời hạn hoàn trả.",
  },
  ReturnInspect: {
    category: "DISPUTE",
    priority: "NORMAL",
    title: "Đã giao hàng hoàn, chờ kiểm tra",
    message: "Đã xác nhận giao hàng hoàn. Thời hạn kiểm tra đã bắt đầu.",
  },
  ReturnDisputed: {
    category: "DISPUTE",
    priority: "HIGH",
    title: "Tranh chấp hàng hoàn đang phân xử",
    message: "Hồ sơ hàng hoàn đã chuyển sang phân xử.",
  },
  Released: {
    category: "ESCROW",
    priority: "NORMAL",
    title: "Giao dịch đã giải ngân",
    message: "Stellar đã xác nhận phân bổ giải ngân cho người bán.",
  },
  Refunded: {
    category: "ESCROW",
    priority: "NORMAL",
    title: "Giao dịch đã hoàn tiền",
    message: "Stellar đã xác nhận phân bổ hoàn tiền cho người mua.",
  },
  Split: {
    category: "ESCROW",
    priority: "NORMAL",
    title: "Đã phân bổ tiền cho hai bên",
    message: "Stellar đã xác nhận phân bổ tiền cho hai bên theo phán quyết.",
  },
  CancelPending: {
    category: "ESCROW",
    priority: "HIGH",
    title: "Có yêu cầu hủy giao dịch",
    message: "Giao dịch đang chờ xác minh yêu cầu hủy từ người bán.",
  },
};

export const DEFAULT_GRANULAR_PREFERENCES = {
  channels: {
    email: false,
    inAppToast: true,
    browserPush: false,
  },
  categories: {
    escrow: true,
    shipping: true,
    dispute: true,
    deadlines: true,
    security: true,
  },
};

export function parseAccountPreferences(row) {
  let parsed = {};
  if (row?.notify_preferences) {
    try {
      parsed = JSON.parse(row.notify_preferences) || {};
    } catch {
      parsed = {};
    }
  }
  const legacyUpdates = Boolean(row?.notify_updates);
  const legacyDeadlines = Boolean(row?.notify_deadlines);
  const emailVerified = Boolean(row?.email_verified_at);

  const categories = {
    escrow: parsed?.categories?.escrow ?? (row?.notify_preferences ? true : legacyUpdates || true),
    shipping: parsed?.categories?.shipping ?? (row?.notify_preferences ? true : legacyUpdates || true),
    dispute: parsed?.categories?.dispute ?? (row?.notify_preferences ? true : legacyUpdates || true),
    deadlines: parsed?.categories?.deadlines ?? (row?.notify_preferences ? true : legacyDeadlines || true),
    security: parsed?.categories?.security ?? true,
  };

  const channels = {
    email: parsed?.channels?.email ?? (legacyUpdates || legacyDeadlines),
    inAppToast: parsed?.channels?.inAppToast ?? true,
    browserPush: parsed?.channels?.browserPush ?? false,
  };

  return {
    updates: legacyUpdates,
    deadlines: legacyDeadlines,
    emailVerified,
    channels,
    categories,
  };
}

export function recipientKeyForAccount(accountId) {
  return `account:${accountId}`;
}

export function recipientKeyForWallet(address) {
  return `wallet:${address}`;
}

export function recipientKeyForUser(user) {
  if (user?.accountId) return recipientKeyForAccount(user.accountId);
  if (user?.address) return recipientKeyForWallet(user.address);
  return null;
}

function shortDeal(dealId) {
  if (!dealId) return "";
  return dealId.length > 10 ? `#${dealId.slice(0, 8)}` : `#${dealId}`;
}

function dealLabel(dealRow) {
  if (!dealRow) return "";
  let title = "";
  if (dealRow.body) {
    try {
      title = JSON.parse(dealRow.body)?.title || "";
    } catch {
      title = "";
    }
  }
  const code = shortDeal(dealRow.id);
  return title ? `${title} (${code})` : `Giao dịch ${code}`;
}

function formatDeadlineVi(unix) {
  if (!unix || !Number.isFinite(Number(unix))) return "";
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(new Date(Number(unix) * 1000));
  } catch {
    return "";
  }
}

async function resolveTargetRecipients(targets) {
  const uniqueWallets = Array.from(
    new Set(targets.map((t) => t?.wallet).filter(Boolean)),
  );
  const uniqueAccounts = Array.from(
    new Set(targets.map((t) => t?.accountId).filter(Boolean)),
  );

  const walletToAccount = new Map();
  if (uniqueWallets.length > 0) {
    const placeholders = uniqueWallets.map(() => "?").join(",");
    const rows = await all(
      `SELECT w.address, a.id AS account_id, a.email_verified_at, a.notify_updates, a.notify_deadlines, a.notify_preferences
       FROM account_wallets w JOIN accounts a ON a.id=w.account_id
       WHERE w.address IN (${placeholders})`,
      ...uniqueWallets,
    );
    for (const r of rows) walletToAccount.set(r.address, r);
  }

  const accountMap = new Map();
  if (uniqueAccounts.length > 0) {
    const placeholders = uniqueAccounts.map(() => "?").join(",");
    const rows = await all(
      `SELECT id AS account_id, email_verified_at, notify_updates, notify_deadlines, notify_preferences
       FROM accounts WHERE id IN (${placeholders})`,
      ...uniqueAccounts,
    );
    for (const r of rows) accountMap.set(r.account_id, r);
  }

  const resolved = new Map();
  for (const target of targets) {
    if (!target) continue;
    if (target.accountId) {
      const acct = accountMap.get(target.accountId);
      const key = recipientKeyForAccount(target.accountId);
      if (!resolved.has(key)) {
        resolved.set(key, {
          recipientKey: key,
          accountId: target.accountId,
          walletAddress: target.wallet ?? null,
          accountRow: acct ?? null,
          roleHref: target.roleHref ?? null,
        });
      }
      continue;
    }
    if (target.wallet) {
      const linked = walletToAccount.get(target.wallet);
      if (linked) {
        const key = recipientKeyForAccount(linked.account_id);
        if (!resolved.has(key)) {
          resolved.set(key, {
            recipientKey: key,
            accountId: linked.account_id,
            walletAddress: target.wallet,
            accountRow: linked,
            roleHref: target.roleHref ?? null,
          });
        }
      } else {
        const key = recipientKeyForWallet(target.wallet);
        if (!resolved.has(key)) {
          resolved.set(key, {
            recipientKey: key,
            accountId: null,
            walletAddress: target.wallet,
            accountRow: null,
            roleHref: target.roleHref ?? null,
          });
        }
      }
    }
  }
  return Array.from(resolved.values());
}

function shouldQueueEmailForRecipient(recipient, mailCategory, notificationCategory) {
  const row = recipient.accountRow;
  if (!row || !row.email_verified_at) return false;
  const prefs = parseAccountPreferences(row);
  if (mailCategory === "deadline") {
    return Boolean(row.notify_deadlines) && prefs.categories.deadlines;
  }
  if (!row.notify_updates) return false;
  if (notificationCategory === "SHIPPING") return prefs.categories.shipping;
  if (notificationCategory === "DISPUTE") return prefs.categories.dispute;
  if (notificationCategory === "SECURITY") return prefs.categories.security;
  return prefs.categories.escrow;
}

export async function insertNotificationAndEmit({
  recipientKey,
  accountId = null,
  walletAddress = null,
  deal = null,
  eventId = null,
  category,
  kind,
  priority = "NORMAL",
  title,
  message,
  href,
  metadata = {},
  createdAt = now(),
}) {
  const id = secret();
  const metaJson = JSON.stringify(metadata);
  const res = await run(
    `INSERT INTO notifications(id,recipient_key,account_id,wallet_address,deal,event_id,category,kind,priority,title,message,href,metadata,created_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(event_id,recipient_key) DO NOTHING`,
    id,
    recipientKey,
    accountId,
    walletAddress,
    deal,
    eventId,
    category,
    kind,
    priority,
    title,
    message,
    href,
    metaJson,
    createdAt,
  );
  if (!res.changes) return null;
  const item = {
    id,
    recipientKey,
    accountId,
    walletAddress,
    deal,
    eventId,
    category,
    kind,
    priority,
    title,
    message,
    href,
    metadata,
    read: false,
    readAt: null,
    createdAt,
  };
  notificationBus.emit(`notify:${recipientKey}`, item);
  if (walletAddress) {
    notificationBus.emit(`notify:wallet:${walletAddress}`, item);
  }
  return item;
}

function phaseHref(dealId, phase, isResolver = false) {
  if (isResolver) return `/arbitration/cases/${dealId}`;
  if (["Disputed", "ReturnRequired", "ReturnInspect", "ReturnDisputed"].includes(phase)) {
    return `/app/disputes/${dealId}`;
  }
  if (phase === "Shipped") return `/app/transactions/${dealId}/tracking`;
  return `/app/transactions/${dealId}`;
}

export async function dispatchEventNotifications({
  eventId,
  deal: dealId,
  actor,
  kind,
  body = {},
  scope = "parties",
  at = now(),
}) {
  const dealRow = dealId
    ? await one(
        `SELECT d.id, d.seller, d.buyer, d.assigned, d.phase, d.escrow_asset, d.quoted_vnd, d.funded_amount_minor, d.amount_minor, t.body
         FROM deals d LEFT JOIN terms t ON t.deal=d.id AND t.version=d.version
         WHERE d.id=?`,
        dealId,
      )
    : null;

  const label = dealLabel(dealRow);
  const adminAddr = process.env.VPAY_ADMIN_ADDRESS?.trim() || null;

  let spec = null;

  if (kind === "EscrowConfirmed" && scope === "parties" && dealRow && NOTICE_PHASES.has(body.phase) && body.phase !== body.previousPhase) {
    const copy = PHASE_COPY[body.phase];
    const targets = [
      { wallet: dealRow.buyer, roleHref: phaseHref(dealId, body.phase, false) },
      { wallet: dealRow.seller, roleHref: phaseHref(dealId, body.phase, false) },
    ];
    if (dealRow.assigned && ["Disputed", "ReturnDisputed", "ReturnInspect", "ReturnRequired"].includes(body.phase)) {
      targets.push({ wallet: dealRow.assigned, roleHref: phaseHref(dealId, body.phase, true) });
    }
    spec = {
      targets,
      category: copy.category,
      priority: copy.priority,
      title: copy.title,
      message: `${label}: ${copy.message}`,
      href: phaseHref(dealId, body.phase, false),
      mailCategory: "update",
      mailPhase: body.phase,
      mailDeadline: null,
    };
  } else if (kind === "DeadlineReminder" && scope === "recipient" && dealRow) {
    const remaining = Number(body.deadline ?? 0) - at;
    const task =
      body.phase === "ReturnRequired"
        ? "Gửi hàng hoàn"
        : body.phase === "ReturnInspect"
          ? "Kiểm tra hàng hoàn"
          : "Xác nhận hoặc kiểm tra hàng đã nhận";
    const dueStr = formatDeadlineVi(body.deadline);
    spec = {
      targets: [{ wallet: actor }],
      category: ["ReturnRequired", "ReturnInspect"].includes(body.phase) ? "DISPUTE" : "ESCROW",
      priority: remaining <= 21600 ? "URGENT" : "HIGH",
      title: "Nhắc thời hạn giao dịch sắp đến",
      message: `${label}: Vui lòng ${task.toLowerCase()}${dueStr ? ` trước ${dueStr}` : ""}.`,
      href: `/app/transactions/${dealId}`,
      mailCategory: "deadline",
      mailPhase: body.phase ?? null,
      mailDeadline: body.deadline ?? null,
    };
  } else if (kind === "EvidenceRequest" && scope === "parties" && dealRow) {
    const targetWallet = body.target === "buyer" ? dealRow.buyer : dealRow.seller;
    const dueStr = formatDeadlineVi(body.due);
    spec = {
      targets: [{ wallet: targetWallet }],
      category: "DISPUTE",
      priority: "URGENT",
      title: "Trọng tài yêu cầu bổ sung chứng cứ",
      message: `${label}: ${body.content || "Hồ sơ có yêu cầu bổ sung bằng chứng."}${dueStr ? ` (Hạn: ${dueStr})` : ""}`,
      href: `/app/disputes/${dealId}/respond`,
      mailCategory: "deadline",
      mailPhase: dealRow.phase ?? null,
      mailDeadline: body.due ?? null,
    };
  } else if (kind === "Accepted" && scope === "parties" && dealRow) {
    spec = {
      targets: [{ wallet: dealRow.seller }],
      category: "ESCROW",
      priority: "NORMAL",
      title: "Người mua đã giữ chỗ giao dịch",
      message: `${label}: Người mua đã chấp nhận điều khoản và đang chuẩn bị nạp ký quỹ.`,
      href: `/app/transactions/${dealId}`,
      mailCategory: null, // In-app only before funding
    };
  } else if (kind === "TermsChangeRequested" && scope === "seller" && dealRow) {
    const snippet = String(body.content || "").slice(0, 140);
    spec = {
      targets: [{ wallet: dealRow.seller }],
      category: "ESCROW",
      priority: "HIGH",
      title: "Yêu cầu chỉnh sửa điều khoản",
      message: `${label}: Người mua đề nghị chỉnh điều khoản — "${snippet}"`,
      href: `/app/transactions/${dealId}`,
      mailCategory: "update",
      mailPhase: dealRow.phase ?? null,
      mailDeadline: null,
    };
  } else if (kind === "LabelDeclared" && dealRow) {
    const isReturn = body.leg === "return";
    const targetWallet = isReturn ? dealRow.seller : dealRow.buyer;
    spec = {
      targets: [{ wallet: targetWallet }],
      category: "SHIPPING",
      priority: "NORMAL",
      title: isReturn ? "Đã khai báo vận đơn trả hàng" : "Người bán đã tạo vận đơn",
      message: `${label}: Mã vận đơn ${body.tracking || ""}${body.carrier ? ` (${body.carrier})` : ""}.`,
      href: `/app/transactions/${dealId}/tracking`,
      mailCategory: null,
    };
  } else if (kind === "CarrierEvent" && dealRow) {
    const importantKinds = new Set(["Delivered", "Failed", "Lost", "NoHandover", "Conflict"]);
    if (importantKinds.has(body.kind)) {
      const isAlert = ["Failed", "Lost", "Conflict"].includes(body.kind);
      const kindLabels = {
        Delivered: "Đơn vị vận chuyển xác nhận đã giao hàng",
        Failed: "Giao hàng thất bại",
        Lost: "Sự cố thất lạc kiện hàng",
        NoHandover: "Ghi nhận chưa bàn giao hàng cho hãng",
        Conflict: "Dữ liệu vận đơn có mâu thuẫn",
      };
      spec = {
        targets: [{ wallet: dealRow.buyer }, { wallet: dealRow.seller }],
        category: "SHIPPING",
        priority: isAlert ? "HIGH" : "NORMAL",
        title: kindLabels[body.kind] || "Cập nhật vận chuyển",
        message: `${label}: ${kindLabels[body.kind] || body.kind} (${body.leg === "return" ? "chiều hoàn" : "chiều giao"}).`,
        href: `/app/transactions/${dealId}/tracking`,
        mailCategory: isAlert ? "update" : null,
        mailPhase: dealRow.phase ?? null,
        mailDeadline: null,
      };
    }
  } else if (kind === "CancelResponse" && dealRow) {
    spec = {
      targets: [{ wallet: dealRow.buyer }],
      category: "ESCROW",
      priority: "HIGH",
      title: body.refundQueued ? "Người bán đồng ý hoàn tiền hủy đơn" : "Phản hồi yêu cầu hủy giao dịch",
      message: `${label}: ${body.content || "Người bán đã phản hồi yêu cầu hủy."}`,
      href: `/app/transactions/${dealId}`,
      mailCategory: "update",
      mailPhase: dealRow.phase ?? null,
      mailDeadline: null,
    };
  } else if (kind === "SettlementProposed" && dealRow) {
    const targetWallet = actor === dealRow.seller ? dealRow.buyer : dealRow.seller;
    spec = {
      targets: [{ wallet: targetWallet }],
      category: "DISPUTE",
      priority: "HIGH",
      title: "Có đề xuất thỏa thuận mới",
      message: `${label}: Đối tác vừa gửi đề xuất phân bổ thỏa thuận cần bạn phản hồi.`,
      href: `/app/disputes/${dealId}`,
      mailCategory: "update",
      mailPhase: dealRow.phase ?? null,
      mailDeadline: null,
    };
  } else if (kind === "SettlementProposalResponded" && dealRow) {
    const targetWallet = actor === dealRow.seller ? dealRow.buyer : dealRow.seller;
    const stateLabel =
      body.state === "ACCEPTED" ? "chấp nhận" : body.state === "DECLINED" ? "từ chối" : "rút lại";
    spec = {
      targets: [{ wallet: targetWallet }],
      category: "DISPUTE",
      priority: "HIGH",
      title: "Phản hồi đề xuất thỏa thuận",
      message: `${label}: Đối tác đã ${stateLabel} phương án thỏa thuận.`,
      href: `/app/disputes/${dealId}`,
      mailCategory: null,
    };
  } else if ((kind === "EvidenceAdded" || kind === "Response") && dealRow) {
    const targets = [];
    if (actor !== dealRow.buyer && dealRow.buyer) targets.push({ wallet: dealRow.buyer });
    if (actor !== dealRow.seller && dealRow.seller) targets.push({ wallet: dealRow.seller });
    if (dealRow.assigned && actor !== dealRow.assigned) {
      targets.push({ wallet: dealRow.assigned, roleHref: `/arbitration/cases/${dealId}` });
    }
    spec = {
      targets,
      category: "DISPUTE",
      priority: "NORMAL",
      title: kind === "EvidenceAdded" ? "Có chứng cứ mới trong hồ sơ" : "Có phản hồi mới trong hồ sơ",
      message: `${label}: ${kind === "EvidenceAdded" ? "Một bên vừa tải lên tài liệu chứng cứ mới." : String(body.content || "").slice(0, 140)}`,
      href: `/app/disputes/${dealId}`,
      mailCategory: null,
    };
  } else if ((kind === "IntentFailed" || kind === "IntentRecoveryRequired") && dealRow && actor && actor !== "system") {
    spec = {
      targets: [{ wallet: actor }],
      category: "FINANCE",
      priority: "HIGH",
      title: kind === "IntentFailed" ? "Lệnh Soroban thất bại" : "Lệnh Soroban cần đối soát",
      message: `${label}: Thao tác ${body.action || "ký quỹ"} chưa hoàn tất trên chuỗi, vui lòng kiểm tra lại.`,
      href: `/app/transactions/${dealId}`,
      mailCategory: null,
    };
  } else if (kind === "SupportOpened") {
    if (adminAddr) {
      spec = {
        targets: [{ wallet: adminAddr }],
        category: "SYSTEM",
        priority: "HIGH",
        title: "Yêu cầu hỗ trợ mới",
        message: `Có yêu cầu hỗ trợ mới (${body.category || "SUPPORT"}) cần tiếp nhận.`,
        href: "/admin/support",
        mailCategory: null,
      };
    }
  } else if (kind === "SupportUpdated" && body.request) {
    const ticket = await one("SELECT requester, subject FROM support_requests WHERE id=?", body.request);
    if (ticket?.requester) {
      const isAccount = ticket.requester.includes("-");
      spec = {
        targets: [isAccount ? { accountId: ticket.requester } : { wallet: ticket.requester }],
        category: "SYSTEM",
        priority: "NORMAL",
        title: "Cập nhật yêu cầu hỗ trợ",
        message: `Yêu cầu "${ticket.subject}" đã chuyển sang trạng thái ${body.status === "RESOLVED" ? "Đã giải quyết" : "Đang xử lý"}.`,
        href: "/app/support",
        mailCategory: null,
      };
    }
  } else if (kind === "AccountTradingRestrictionChanged" && body.accountId) {
    spec = {
      targets: [{ accountId: body.accountId }],
      category: "SECURITY",
      priority: "URGENT",
      title: body.restricted ? "Tài khoản bị hạn chế giao dịch mới" : "Đã gỡ hạn chế giao dịch",
      message: body.reason ? `Lý do: ${String(body.reason).slice(0, 180)}` : "Trạng thái quyền giao dịch của tài khoản đã được cập nhật.",
      href: "/app/settings",
      mailCategory: null,
    };
  } else if (kind === "IdentityStatusUpdated" && body.check) {
    const check = await one("SELECT account_id FROM identity_checks WHERE id=?", body.check);
    if (check?.account_id) {
      spec = {
        targets: [{ accountId: check.account_id }],
        category: "SECURITY",
        priority: "HIGH",
        title: "Cập nhật trạng thái xác minh danh tính",
        message:
          body.status === "VERIFIED"
            ? "Hồ sơ xác minh danh tính của bạn đã được phê duyệt."
            : "Hồ sơ xác minh danh tính chưa đạt, vui lòng kiểm tra lại trong Cài đặt.",
        href: "/app/settings",
        mailCategory: null,
      };
    }
  } else if (scope === "staff" && adminAddr && kind !== "Denied") {
    const owner = body.owner && body.owner !== "admin" ? body.owner : adminAddr;
    spec = {
      targets: [
        {
          wallet: owner,
          roleHref: owner === adminAddr ? "/admin/reconciliation" : dealId ? `/arbitration/cases/${dealId}` : "/arbitration/cases",
        },
      ],
      category: "SYSTEM",
      priority: "HIGH",
      title: `Cảnh báo vận hành: ${kind}`,
      message: dealId ? `${label}: Hệ thống ghi nhận cảnh báo ${kind}.` : `Hệ thống ghi nhận sự kiện ${kind}.`,
      href: "/admin/reconciliation",
      mailCategory: null,
    };
  }

  if (!spec || !spec.targets?.length) return;

  const recipients = await resolveTargetRecipients(spec.targets);
  for (const recipient of recipients) {
    const href = recipient.roleHref || spec.href;
    await insertNotificationAndEmit({
      recipientKey: recipient.recipientKey,
      accountId: recipient.accountId,
      walletAddress: recipient.walletAddress,
      deal: dealId ?? null,
      eventId,
      category: spec.category,
      kind,
      priority: spec.priority,
      title: spec.title,
      message: spec.message,
      href,
      metadata: {
        dealTitle: dealRow?.body ? (() => { try { return JSON.parse(dealRow.body)?.title ?? null; } catch { return null; } })() : null,
        phase: body.phase ?? dealRow?.phase ?? null,
        deadline: body.deadline ?? body.due ?? null,
        escrowAsset: dealRow?.escrow_asset ?? null,
        quotedVnd: dealRow?.quoted_vnd ?? null,
        amountMinor: dealRow?.funded_amount_minor ?? dealRow?.amount_minor ?? null,
        actor,
      },
      createdAt: at,
    });

    if (spec.mailCategory && dealId && recipient.accountId && shouldQueueEmailForRecipient(recipient, spec.mailCategory, spec.category)) {
      const deadline = spec.mailDeadline ?? null;
      const expires = Math.min(at + 86400, deadline ?? Infinity);
      const payloadJson = JSON.stringify({
        title: spec.title,
        message: spec.message,
        href,
        category: spec.category,
        priority: spec.priority,
        dealLabel: label,
        escrowAsset: dealRow?.escrow_asset ?? null,
        quotedVnd: dealRow?.quoted_vnd ?? null,
        amountMinor: dealRow?.funded_amount_minor ?? dealRow?.amount_minor ?? null,
      });
      await run(
        `INSERT INTO transaction_mail(id,event_id,account_id,deal,category,kind,phase,deadline,expires,next_attempt,subject,payload_json)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(event_id,account_id) DO NOTHING`,
        secret(),
        eventId,
        recipient.accountId,
        dealId,
        spec.mailCategory,
        kind,
        spec.mailPhase ?? null,
        deadline,
        expires,
        at,
        spec.mailCategory === "deadline" ? "Nhắc thời hạn giao dịch VPay" : `VPay: ${spec.title}`,
        payloadJson,
      );
    }
  }
}

function inboxScopeClause(user) {
  if (user.accountId) {
    return {
      where: `(recipient_key=? OR (account_id IS NULL AND wallet_address IN (SELECT address FROM account_wallets WHERE account_id=?)))`,
      args: [recipientKeyForAccount(user.accountId), user.accountId],
    };
  }
  return {
    where: `recipient_key=?`,
    args: [recipientKeyForWallet(user.address)],
  };
}

function serializeNotification(row) {
  let metadata = {};
  try {
    metadata = row.metadata ? JSON.parse(row.metadata) : {};
  } catch {
    metadata = {};
  }
  return {
    id: row.id,
    deal: row.deal ?? null,
    category: row.category,
    kind: row.kind,
    priority: row.priority,
    title: row.title,
    message: row.message,
    href: row.href,
    metadata,
    read: Boolean(row.read_at),
    readAt: row.read_at ? Number(row.read_at) : null,
    createdAt: Number(row.created_at),
  };
}

export async function getUnreadNotificationCount(user) {
  const scope = inboxScopeClause(user);
  const row = await one(
    `SELECT count(*) AS unread,
            sum(CASE WHEN priority='URGENT' THEN 1 ELSE 0 END) AS urgent
     FROM notifications
     WHERE ${scope.where} AND archived_at IS NULL AND read_at IS NULL`,
    ...scope.args,
  );
  return {
    unreadCount: Number(row?.unread ?? 0),
    urgentCount: Number(row?.urgent ?? 0),
  };
}

export async function listNotificationInbox(user, searchParams) {
  const scope = inboxScopeClause(user);
  const category = searchParams.get("category")?.trim().toUpperCase();
  const priority = searchParams.get("priority")?.trim().toUpperCase();
  const unreadOnly = searchParams.get("unread") === "1" || searchParams.get("unreadOnly") === "1";
  const q = (searchParams.get("q") ?? "").trim().toLowerCase();
  const limit = integer(Number(searchParams.get("limit") ?? 25), 1, 100);
  const offset = integer(Number(searchParams.get("offset") ?? 0), 0, 10000);

  const conditions = [scope.where, "archived_at IS NULL"];
  const args = [...scope.args];

  if (category && category !== "ALL") {
    conditions.push("category=?");
    args.push(category);
  }
  if (priority && priority !== "ALL") {
    conditions.push("priority=?");
    args.push(priority);
  }
  if (unreadOnly) {
    conditions.push("read_at IS NULL");
  }
  if (q) {
    conditions.push("(lower(title) LIKE ? OR lower(message) LIKE ? OR lower(COALESCE(deal,'')) LIKE ?)");
    const like = `%${q}%`;
    args.push(like, like, like);
  }

  const whereSql = conditions.join(" AND ");
  const [rows, countRow, unreadSummary] = await Promise.all([
    all(
      `SELECT * FROM notifications WHERE ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      ...args,
      limit,
      offset,
    ),
    one(`SELECT count(*) AS total FROM notifications WHERE ${whereSql}`, ...args),
    getUnreadNotificationCount(user),
  ]);

  const total = Number(countRow?.total ?? 0);
  return {
    items: rows.map(serializeNotification),
    unreadCount: unreadSummary.unreadCount,
    urgentCount: unreadSummary.urgentCount,
    total,
    hasMore: offset + rows.length < total,
  };
}

export async function markNotificationRead(user, id) {
  const scope = inboxScopeClause(user);
  const cleanId = string(id, 128);
  const time = now();
  await run(
    `UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE id=? AND ${scope.where}`,
    time,
    cleanId,
    ...scope.args,
  );
  return getUnreadNotificationCount(user);
}

export async function markAllNotificationsRead(user, body = {}) {
  const scope = inboxScopeClause(user);
  const category = typeof body?.category === "string" ? body.category.trim().toUpperCase() : "";
  const time = now();
  const extra = category && category !== "ALL" ? " AND category=?" : "";
  const args = category && category !== "ALL" ? [time, ...scope.args, category] : [time, ...scope.args];
  await run(
    `UPDATE notifications SET read_at=? WHERE ${scope.where} AND archived_at IS NULL AND read_at IS NULL${extra}`,
    ...args,
  );
  return getUnreadNotificationCount(user);
}

export async function archiveNotification(user, id) {
  const scope = inboxScopeClause(user);
  const cleanId = string(id, 128);
  const time = now();
  await run(
    `UPDATE notifications SET archived_at=COALESCE(archived_at,?), read_at=COALESCE(read_at,?) WHERE id=? AND ${scope.where}`,
    time,
    time,
    cleanId,
    ...scope.args,
  );
  return getUnreadNotificationCount(user);
}

export async function listNotificationsSince(user, sinceCreatedAt, limit = 100) {
  const scope = inboxScopeClause(user);
  const rows = await all(
    `SELECT * FROM notifications
     WHERE ${scope.where} AND archived_at IS NULL AND created_at >= ?
     ORDER BY created_at ASC, id ASC
     LIMIT ?`,
    ...scope.args,
    sinceCreatedAt,
    limit,
  );
  return rows.map(serializeNotification);
}

function sanitizeAdminNotificationHref(raw) {
  if (typeof raw !== "string") return "/app/notifications";
  const candidate = raw.trim().slice(0, 200);
  if (!/^\/(?![\\/])/.test(candidate) || /[\x00-\x1f\x7f]/.test(candidate)) {
    return "/app/notifications";
  }
  try {
    const parsed = new URL(candidate, "https://vpay.invalid");
    if (parsed.origin !== "https://vpay.invalid") return "/app/notifications";
    if (!/^\/(?![\\/])/.test(parsed.pathname)) return "/app/notifications";
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/app/notifications";
  }
}

export async function sendAdminNotification(operator, body, mailQueueFn) {
  const scopeType = body?.scope === "all" ? "all" : "target";
  const category = ["ESCROW", "SHIPPING", "DISPUTE", "FINANCE", "SECURITY", "SYSTEM"].includes(body?.category)
    ? body.category
    : "SYSTEM";
  const priority = ["NORMAL", "HIGH", "URGENT"].includes(body?.priority) ? body.priority : "NORMAL";
  const title = string(body?.title, 120);
  const message = string(body?.message, 1000);
  const rawHref = sanitizeAdminNotificationHref(body?.href);
  const sendEmail = Boolean(body?.sendEmail);
  const createdAt = now();

  let targets = [];
  if (scopeType === "all") {
    const accounts = await all("SELECT id, email, email_verified_at FROM accounts");
    targets = accounts.map((a) => ({ accountId: a.id }));
  } else {
    const targetInput = string(body?.target, 254);
    if (targetInput.includes("@")) {
      const acct = await one("SELECT id FROM accounts WHERE email=?", targetInput.toLowerCase());
      insist(acct, 404, "Không tìm thấy tài khoản với email này");
      targets = [{ accountId: acct.id }];
    } else if (/^G[A-Z2-7]{55}$/.test(targetInput)) {
      targets = [{ wallet: targetInput }];
    } else {
      const acct = await one("SELECT id FROM accounts WHERE id=?", targetInput);
      insist(acct, 404, "Không tìm thấy tài khoản nhận thông báo");
      targets = [{ accountId: acct.id }];
    }
  }

  const resolved = await resolveTargetRecipients(targets);
  let sentCount = 0;
  let queuedEmails = 0;

  for (const recipient of resolved) {
    const item = await insertNotificationAndEmit({
      recipientKey: recipient.recipientKey,
      accountId: recipient.accountId,
      walletAddress: recipient.walletAddress,
      deal: null,
      eventId: null,
      category,
      kind: "AdminNotice",
      priority,
      title,
      message,
      href: rawHref,
      metadata: {
        sentBy: operator.address,
        broadcast: scopeType === "all",
      },
      createdAt,
    });
    if (item) sentCount += 1;
    if (sendEmail && recipient.accountId && recipient.accountRow?.email_verified_at && mailQueueFn) {
      await mailQueueFn({
        accountId: recipient.accountId,
        title,
        message,
        href: rawHref,
        category,
        priority,
        createdAt,
      });
      queuedEmails += 1;
    }
  }

  return { ok: true, sentCount, queuedEmails };
}

export async function sendDealInvitationNotification({
  dealId,
  sellerAddress,
  targetEmail,
  token,
}) {
  if (!dealId || !targetEmail || !token) return { notified: false };
  const normalizedEmail = String(targetEmail).trim().toLowerCase();
  const acct = await one(
    "SELECT id, email, email_verified_at, notify_updates, notify_deadlines, notify_preferences FROM accounts WHERE email=?",
    normalizedEmail,
  );
  if (!acct) return { notified: false };

  const dealRow = await one(
    `SELECT d.id, d.phase, d.invite_until, d.escrow_asset, d.quoted_vnd, d.amount_minor, t.body
     FROM deals d LEFT JOIN terms t ON t.deal=d.id AND t.version=d.version
     WHERE d.id=?`,
    dealId,
  );
  if (!dealRow || dealRow.phase !== "AwaitingBuyer") return { notified: false };

  const label = dealLabel(dealRow);
  const href = `/join/${encodeURIComponent(token)}`;
  const title = "Bạn nhận được lời mời giao dịch mới";
  const message = `${label}: Người bán đã gửi lời mời tham gia giao dịch dành riêng cho email của bạn. Nhấn để xem điều khoản và xác nhận.`;
  const createdAt = now();

  const item = await insertNotificationAndEmit({
    recipientKey: recipientKeyForAccount(acct.id),
    accountId: acct.id,
    walletAddress: null,
    deal: dealId,
    eventId: null,
    category: "ESCROW",
    kind: "DealInvitation",
    priority: "HIGH",
    title,
    message,
    href,
    metadata: {
      seller: sellerAddress ?? null,
      dealTitle: dealRow.body ? (() => { try { return JSON.parse(dealRow.body)?.title ?? null; } catch { return null; } })() : null,
      escrowAsset: dealRow.escrow_asset ?? null,
      quotedVnd: dealRow.quoted_vnd ?? null,
      amountMinor: dealRow.amount_minor ?? null,
    },
    createdAt,
  });

  if (shouldQueueEmailForRecipient({ accountRow: acct }, "update", "ESCROW")) {
    const pseudoEventId = -Math.floor(Math.random() * 1e12) - 1;
    const expires = Math.min(createdAt + 86400, Number(dealRow.invite_until || createdAt + 86400));
    const payloadJson = JSON.stringify({
      title,
      message,
      href,
      category: "ESCROW",
      priority: "HIGH",
      dealLabel: label,
      inviteToken: token,
    });
    await run(
      `INSERT INTO transaction_mail(id,event_id,account_id,deal,category,kind,phase,deadline,expires,next_attempt,subject,payload_json)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(event_id,account_id) DO NOTHING`,
      secret(),
      pseudoEventId,
      acct.id,
      dealId,
      "update",
      "DealInvitation",
      "AwaitingBuyer",
      dealRow.invite_until ?? null,
      expires,
      createdAt,
      `VPay: ${title}`,
      payloadJson,
    );
  }

  return { notified: Boolean(item) };
}

export async function listMailDeliveries() {
  const [txRows, acctRows] = await Promise.all([
    all(
      `SELECT m.id, m.deal, m.category, m.kind, m.phase, m.attempts, m.sent_at, m.next_attempt, m.expires, m.subject, m.last_error, a.email
       FROM transaction_mail m LEFT JOIN accounts a ON a.id=m.account_id
       ORDER BY COALESCE(m.sent_at, m.next_attempt) DESC, m.id DESC LIMIT 50`,
    ),
    all(
      `SELECT m.id, m.purpose, COALESCE(m.destination, a.email) AS email, m.attempts, m.sent_at, m.next_attempt, m.expires, m.last_error
       FROM account_mail m LEFT JOIN accounts a ON a.id=m.account_id
       ORDER BY COALESCE(m.sent_at, m.next_attempt) DESC, m.id DESC LIMIT 30`,
    ),
  ]);
  return {
    transactionMail: txRows,
    accountMail: acctRows,
  };
}
