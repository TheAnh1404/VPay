import { createHmac } from "node:crypto";
import { all, atomic, one, run } from "./db.mjs";
import { equal, insist, now, secret } from "./common.mjs";
import { parseAccountPreferences } from "./notifications.mjs";

function config() {
  const relay = process.env.VPAY_MAIL_RELAY_URL?.trim();
  const relayToken = process.env.VPAY_MAIL_RELAY_TOKEN?.trim();
  const tokenSecret = process.env.VPAY_EMAIL_TOKEN_SECRET?.trim();
  if (relayToken?.length < 32 || tokenSecret?.length < 32 || !relayToken || !tokenSecret) return null;
  try {
    const url = new URL(relay);
    if (url.protocol === "https:" && !url.username && !url.password)
      return { url, relayToken, tokenSecret };
  } catch {
    return null;
  }
  return null;
}

export const accountMailEnabled = () => config() !== null;

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderVPayEmail({
  title,
  badge = "VPay Escrow",
  summary,
  details = [],
  ctaLabel = "Mở VPay",
  ctaUrl,
  footerNote = "Bạn nhận được email này vì đã bật thông báo trên tài khoản VPay.",
}) {
  const textLines = [title, "", summary];
  if (details.length > 0) {
    textLines.push("");
    for (const d of details) {
      if (d?.label && d?.value) textLines.push(`${d.label}: ${d.value}`);
    }
  }
  if (ctaUrl) {
    textLines.push("", ctaUrl);
  }
  textLines.push("", footerNote);

  const detailRowsHtml = details
    .filter((d) => d?.label && d?.value)
    .map(
      (d) => `
      <tr>
        <td style="padding:8px 0;font-size:13px;color:#44474a;border-bottom:1px solid #eef1f7;width:40%;">${escapeHtml(d.label)}</td>
        <td style="padding:8px 0;font-size:13px;font-weight:600;color:#161c24;border-bottom:1px solid #eef1f7;text-align:right;">${escapeHtml(d.value)}</td>
      </tr>`,
    )
    .join("");

  const html = `<!doctype html>
<html lang="vi">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#f8f9ff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#161c24;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #dde3ee;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background:#151719;padding:18px 24px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr>
            <td style="font-size:18px;font-weight:700;color:#ffffff;letter-spacing:-0.02em;">VPay</td>
            <td align="right"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#16865b;color:#ffffff;font-size:11px;font-weight:600;">${escapeHtml(badge)}</span></td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <h1 style="margin:0 0 12px;font-size:18px;line-height:1.4;color:#161c24;">${escapeHtml(title)}</h1>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#44474a;">${escapeHtml(summary)}</p>
        ${
          detailRowsHtml
            ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px;background:#eff4ff;border-radius:8px;padding:8px 14px;">${detailRowsHtml}</table>`
            : ""
        }
        ${
          ctaUrl
            ? `<p style="margin:0 0 8px;"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:11px 18px;background:#151719;color:#ffffff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">${escapeHtml(ctaLabel)}</a></p>`
            : ""
        }
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;background:#f8f9ff;border-top:1px solid #dde3ee;font-size:12px;line-height:1.5;color:#626872;">
        ${escapeHtml(footerNote)}
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    text: textLines.join("\n"),
    html,
  };
}

async function sendMail(settings, id, message) {
  const response = await fetch(settings.url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: {
      Authorization: `Bearer ${settings.relayToken}`,
      "Content-Type": "application/json",
      "Idempotency-Key": id,
    },
    body: JSON.stringify(message),
  });
  if (!response.ok) throw new Error(`Mail relay rejected the request (${response.status})`);
}

function nextMailAttempt(attempts) {
  return now() + Math.min(900, 30 * 2 ** Math.min(attempts, 5));
}

export async function noticePreferences(user, body) {
  insist(user.accountId, 403, "Vui lòng đăng nhập bằng email");
  const preferences = async () => {
    const row = await one(
      "SELECT notify_updates,notify_deadlines,notify_preferences,email_verified_at FROM accounts WHERE id=?",
      user.accountId,
    );
    const parsed = parseAccountPreferences(row);
    return {
      ...parsed,
      deliveryEnabled: accountMailEnabled(),
    };
  };
  if (body === undefined) return preferences();

  const hasLegacy = typeof body.updates === "boolean" && typeof body.deadlines === "boolean";
  const hasGranular =
    body.categories &&
    typeof body.categories === "object" &&
    body.channels &&
    typeof body.channels === "object";
  insist(hasLegacy || hasGranular, 400, "Tùy chọn thông báo không hợp lệ");

  return atomic(async () => {
    const current = await preferences();
    const nextCategories = hasGranular
      ? {
          escrow: Boolean(body.categories.escrow),
          shipping: Boolean(body.categories.shipping),
          dispute: Boolean(body.categories.dispute),
          deadlines: Boolean(body.categories.deadlines),
          security: body.categories.security === undefined ? true : Boolean(body.categories.security),
        }
      : {
          ...current.categories,
          escrow: body.updates,
          shipping: body.updates,
          dispute: body.updates,
          deadlines: body.deadlines,
        };

    const nextUpdates = hasLegacy
      ? body.updates
      : Boolean(
          body.channels?.email &&
            (nextCategories.escrow || nextCategories.shipping || nextCategories.dispute),
        );
    const nextDeadlines = hasLegacy
      ? body.deadlines
      : Boolean(body.channels?.email && nextCategories.deadlines);

    const nextChannels = hasGranular
      ? {
          email: Boolean(body.channels.email),
          inAppToast:
            body.channels.inAppToast === undefined
              ? current.channels.inAppToast
              : Boolean(body.channels.inAppToast),
          browserPush:
            body.channels.browserPush === undefined
              ? current.channels.browserPush
              : Boolean(body.channels.browserPush),
        }
      : {
          ...current.channels,
          email: Boolean(nextUpdates || nextDeadlines),
        };

    const enablingEmail =
      (nextUpdates && !current.updates) ||
      (nextDeadlines && !current.deadlines) ||
      (nextChannels.email && !current.channels.email);

    if (enablingEmail) {
      insist(current.deliveryEnabled, 503, "Dịch vụ email VPay chưa được cấu hình");
      insist(current.emailVerified, 409, "Hãy xác minh email trước khi bật thông báo");
    }

    const storedJson = JSON.stringify({
      channels: nextChannels,
      categories: nextCategories,
    });

    await run(
      "UPDATE accounts SET notify_updates=?,notify_deadlines=?,notify_preferences=? WHERE id=?",
      Number(nextUpdates),
      Number(nextDeadlines),
      storedJson,
      user.accountId,
    );
    await run(
      `DELETE FROM transaction_mail WHERE account_id=? AND sent_at IS NULL
       AND ((category='update' AND ?=0) OR (category='deadline' AND ?=0))`,
      user.accountId,
      Number(nextUpdates),
      Number(nextDeadlines),
    );
    return preferences();
  });
}

export async function queueAccountMail(accountId, purpose, destination = null) {
  const time = now();
  return run(
    "INSERT INTO account_mail(id,account_id,purpose,expires,next_attempt,destination) VALUES(?,?,?,?,?,?)",
    secret(), accountId, purpose, time + (purpose === "verify" ? 86400 : 1800), time, destination,
  );
}

export async function queueAdminNoticeMail({
  accountId,
  title,
  message,
  href,
  category,
  priority,
  createdAt = now(),
}) {
  const id = secret();
  const pseudoEventId = -Math.floor(Math.random() * 1e12) - 1;
  const payloadJson = JSON.stringify({
    title,
    message,
    href: href || "/app/notifications",
    category,
    priority,
    isAdminNotice: true,
  });
  await run(
    `INSERT INTO transaction_mail(id,event_id,account_id,deal,category,kind,phase,deadline,expires,next_attempt,subject,payload_json)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    pseudoEventId,
    accountId,
    "__admin__",
    "update",
    "AdminNotice",
    null,
    null,
    createdAt + 86400,
    createdAt,
    `VPay: ${title}`,
    payloadJson,
  );
}

function proof(id, purpose, tokenSecret) {
  return createHmac("sha256", tokenSecret).update(`${purpose}:${id}`).digest("hex");
}

export function accountMailId(token, purpose) {
  const settings = config();
  insist(settings, 503, "Dịch vụ email VPay chưa được cấu hình");
  const match = typeof token === "string" && /^([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(token);
  insist(match && equal(match[2], proof(match[1], purpose, settings.tokenSecret)),
    400, "Liên kết đã dùng, hết hạn hoặc không hợp lệ");
  return match[1];
}

export async function deliverAccountMail(webOrigin) {
  const settings = config();
  if (!settings) return;
  const time = now();
  await run("DELETE FROM account_mail WHERE expires<=?", time);
  const jobs = await all(
    `SELECT m.id,m.purpose,COALESCE(m.destination,a.email) AS email FROM account_mail m JOIN accounts a ON a.id=m.account_id
     WHERE m.sent_at IS NULL AND m.next_attempt<=? ORDER BY m.next_attempt,m.id LIMIT 5`,
    time,
  );
  await Promise.all(jobs.map(async (job) => {
    const claimed = await one(
      `UPDATE account_mail SET next_attempt=?,attempts=attempts+1
       WHERE id=? AND sent_at IS NULL AND next_attempt<=? AND expires>? RETURNING attempts`,
      time + 60, job.id, time, time,
    );
    if (!claimed) return;
    const verify = job.purpose === "verify";
    const change = job.purpose === "email_change";
    const link = new URL(verify || change ? "/verify-email" : "/reset-password", webOrigin);
    link.hash = `token=${job.id}.${proof(job.id, job.purpose, settings.tokenSecret)}${change ? "&change=1" : ""}`;
    const subject = change
      ? "Xác nhận email đăng nhập mới"
      : verify
        ? "Xác minh email VPay"
        : "Đặt lại mật khẩu VPay";
    const summary = change
      ? "Mở liên kết trong 30 phút để xác nhận địa chỉ email đăng nhập mới."
      : verify
        ? "Mở liên kết để xác minh email VPay trong 24 giờ."
        : "Mở liên kết để đặt mật khẩu mới cho VPay trong 30 phút.";
    const rendered = renderVPayEmail({
      title: subject,
      badge: "Bảo mật tài khoản",
      summary,
      ctaLabel: change ? "Xác nhận email mới" : verify ? "Xác minh email" : "Đặt lại mật khẩu",
      ctaUrl: String(link),
      footerNote: "Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email và kiểm tra bảo mật tài khoản VPay.",
    });
    try {
      await sendMail(settings, job.id, {
        to: job.email,
        subject,
        text: `${summary}\n${link}`,
        html: rendered.html,
      });
      await run("UPDATE account_mail SET sent_at=?, last_error=NULL WHERE id=?", now(), job.id);
    } catch (err) {
      await run(
        "UPDATE account_mail SET next_attempt=?, last_error=? WHERE id=?",
        nextMailAttempt(claimed.attempts),
        err instanceof Error ? err.message.slice(0, 300) : "Send failed",
        job.id,
      );
    }
  }));
}

const phaseMessage = {
  Funded: "Stellar đã xác nhận ký quỹ.",
  Shipped: "Đơn vị vận chuyển đã xác nhận bàn giao.",
  Inspecting: "Đã xác nhận giao hàng. Thời hạn hậu kiểm đã bắt đầu.",
  Disputed: "Giao dịch đã chuyển sang phân xử.",
  ReturnRequired: "Đã có yêu cầu gửi trả hàng.",
  ReturnInspect: "Đã xác nhận giao hàng hoàn. Thời hạn kiểm tra đã bắt đầu.",
  ReturnDisputed: "Hồ sơ hàng hoàn đã chuyển sang phân xử.",
  Released: "Stellar đã xác nhận phân bổ giải ngân.",
  Refunded: "Stellar đã xác nhận phân bổ hoàn tiền.",
  Split: "Stellar đã xác nhận phân bổ tiền cho hai bên.",
  CancelPending: "Giao dịch đang chờ xác minh yêu cầu hủy.",
};

export async function deliverTransactionMail(webOrigin) {
  const settings = config();
  if (!settings) return;
  const time = now();
  await run("DELETE FROM transaction_mail WHERE expires<=?", time);
  const pending = await all(
    "SELECT id FROM transaction_mail WHERE sent_at IS NULL AND next_attempt<=? ORDER BY next_attempt,id LIMIT 10",
    time,
  );
  await Promise.all(pending.map(async ({ id }) => {
    const job = await atomic(async () => {
      const claimed = await one(
        `UPDATE transaction_mail SET next_attempt=?, attempts=attempts+1
         WHERE id=? AND sent_at IS NULL AND next_attempt<=? AND expires>? RETURNING *`,
        time + 60, id, time, time,
      );
      if (!claimed) return null;
      const recipient = await one(
        `SELECT a.email,a.email_verified_at,a.notify_updates,a.notify_deadlines,d.phase AS current_phase,d.deadline AS current_deadline
         FROM accounts a LEFT JOIN deals d ON d.id=? WHERE a.id=?`,
        claimed.deal, claimed.account_id,
      );
      const isAdminNotice = claimed.kind === "AdminNotice";
      const isInviteNotice = claimed.kind === "DealInvitation";
      const optedIn =
        recipient &&
        (isAdminNotice ||
          (claimed.category === "deadline" ? recipient.notify_deadlines : recipient.notify_updates));
      const obsolete =
        !recipient ||
        (!isAdminNotice &&
          ((isInviteNotice && recipient.current_phase !== "AwaitingBuyer") ||
            (claimed.kind === "DeadlineReminder" &&
              (recipient.current_phase !== claimed.phase || Number(recipient.current_deadline) !== Number(claimed.deadline))) ||
            (claimed.kind === "EvidenceRequest" &&
              !["Disputed", "ReturnDisputed", "ReturnRequired", "ReturnInspect"].includes(recipient.current_phase))));
      if (!optedIn || !recipient.email_verified_at || obsolete) {
        await run("DELETE FROM transaction_mail WHERE id=?", id);
        return null;
      }
      return { ...claimed, email: recipient.email };
    });
    if (!job) return;

    let payload = null;
    if (job.payload_json) {
      try {
        payload = JSON.parse(job.payload_json);
      } catch {
        payload = null;
      }
    }

    const link = new URL(
      payload?.href || (job.deal === "__admin__" ? "/app/notifications" : `/app/transactions/${encodeURIComponent(job.deal)}`),
      webOrigin,
    );
    const dealLink = job.deal && job.deal !== "__admin__"
      ? new URL(`/app/transactions/${encodeURIComponent(job.deal)}`, webOrigin)
      : link;

    const legacyMessage =
      job.kind === "DeadlineReminder"
        ? "Giao dịch có thời hạn sắp đến."
        : job.kind === "EvidenceRequest"
          ? "Hồ sơ có yêu cầu bổ sung bằng chứng."
          : phaseMessage[job.phase] || "Giao dịch có cập nhật mới.";

    const subject =
      job.subject ||
      (job.category === "deadline" ? "Nhắc thời hạn giao dịch VPay" : "Cập nhật giao dịch VPay");
    const bodySummary =
      job.phase === "Released"
        ? `${payload?.message || legacyMessage} (${phaseMessage.Released})`
        : payload?.message || legacyMessage;

    const details = [];
    if (payload?.dealLabel) details.push({ label: "Giao dịch", value: payload.dealLabel });
    if (job.phase) details.push({ label: "Trạng thái", value: job.phase });
    if (job.deadline) {
      details.push({
        label: "Thời hạn",
        value: new Intl.DateTimeFormat("vi-VN", {
          dateStyle: "short",
          timeStyle: "short",
          timeZone: "Asia/Ho_Chi_Minh",
        }).format(new Date(Number(job.deadline) * 1000)),
      });
    }

    const rendered = renderVPayEmail({
      title: payload?.title || subject,
      badge: job.category === "deadline" ? "Nhắc thời hạn" : payload?.isAdminNotice ? "Thông báo hệ thống" : "Cập nhật VPay",
      summary: bodySummary,
      details,
      ctaLabel: job.deal === "__admin__" ? "Mở trung tâm thông báo" : "Mở chi tiết giao dịch",
      ctaUrl: String(link),
    });

    const textPayload = `${bodySummary}\nMở VPay để xem trạng thái mới nhất và thao tác cần thực hiện.\n${dealLink}`;
    try {
      await sendMail(settings, id, {
        to: job.email,
        subject,
        text: textPayload,
        html: rendered.html,
      });
      await run("UPDATE transaction_mail SET sent_at=?, last_error=NULL WHERE id=?", now(), id);
    } catch (err) {
      await run(
        "UPDATE transaction_mail SET next_attempt=?, last_error=? WHERE id=?",
        nextMailAttempt(job.attempts),
        err instanceof Error ? err.message.slice(0, 300) : "Send failed",
        id,
      );
    }
  }));
}

export async function sendTestNotificationEmail(user, webOrigin) {
  insist(user.accountId, 403, "Vui lòng đăng nhập bằng email");
  const settings = config();
  insist(settings, 503, "Dịch vụ email VPay chưa được cấu hình");
  const acct = await one("SELECT email,email_verified_at,name FROM accounts WHERE id=?", user.accountId);
  insist(acct?.email, 404, "Không tìm thấy tài khoản email");
  insist(acct.email_verified_at, 409, "Hãy xác minh email trước khi gửi email kiểm tra");

  const key = `test-mail:${user.accountId}`;
  const time = now();
  const attempt = await one("SELECT attempts,expires FROM password_attempts WHERE identifier=?", key);
  if (attempt && Number(attempt.expires) > time && Number(attempt.attempts) >= 3) {
    insist(false, 429, "Bạn đã gửi email kiểm tra nhiều lần. Vui lòng thử lại sau 15 phút.");
  }
  if (!attempt || Number(attempt.expires) <= time) {
    await run(
      "INSERT INTO password_attempts(identifier,attempts,expires) VALUES(?,1,?) ON CONFLICT(identifier) DO UPDATE SET attempts=1,expires=?",
      key,
      time + 900,
      time + 900,
    );
  } else {
    await run("UPDATE password_attempts SET attempts=attempts+1 WHERE identifier=?", key);
  }

  const link = new URL("/app/settings", webOrigin);
  const rendered = renderVPayEmail({
    title: "Kiểm tra kết nối email thông báo VPay",
    badge: "Email kiểm tra",
    summary: `Xin chào ${acct.name || acct.email}, địa chỉ email của bạn đã sẵn sàng nhận thông báo giao dịch, vận chuyển và nhắc thời hạn từ VPay.`,
    details: [
      { label: "Email nhận", value: acct.email },
      { label: "Trạng thái", value: "Đã xác minh" },
    ],
    ctaLabel: "Quản lý cài đặt thông báo",
    ctaUrl: String(link),
  });

  await sendMail(settings, secret(), {
    to: acct.email,
    subject: "Email kiểm tra cấu hình thông báo VPay",
    text: rendered.text,
    html: rendered.html,
  });

  return { ok: true, to: acct.email };
}
