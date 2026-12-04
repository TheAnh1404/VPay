import { createHmac } from "node:crypto";
import { all, atomic, one, run } from "./db.mjs";
import { equal, insist, now, secret } from "./common.mjs";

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
  if (!response.ok) throw new Error("Mail relay rejected the request");
}

function nextMailAttempt(attempts) {
  return now() + Math.min(900, 30 * 2 ** Math.min(attempts, 5));
}

export async function noticePreferences(user, body) {
  insist(user.accountId, 403, "Vui lòng đăng nhập bằng email");
  const preferences = async () => {
    const row = await one(
      "SELECT notify_updates,notify_deadlines,email_verified_at FROM accounts WHERE id=?",
      user.accountId,
    );
    return {
      updates: Boolean(row.notify_updates),
      deadlines: Boolean(row.notify_deadlines),
      emailVerified: Boolean(row.email_verified_at),
      deliveryEnabled: accountMailEnabled(),
    };
  };
  if (body === undefined) return preferences();
  insist(typeof body.updates === "boolean" && typeof body.deadlines === "boolean",
    400, "Tùy chọn thông báo không hợp lệ");
  return atomic(async () => {
    const row = await preferences();
    if ((body.updates && !row.updates) || (body.deadlines && !row.deadlines)) {
      insist(row.deliveryEnabled, 503, "Dịch vụ email VPay chưa được cấu hình");
      insist(row.emailVerified, 409, "Hãy xác minh email trước khi bật thông báo");
    }
    await run("UPDATE accounts SET notify_updates=?,notify_deadlines=? WHERE id=?",
      Number(body.updates), Number(body.deadlines), user.accountId);
    await run(
      `DELETE FROM transaction_mail WHERE account_id=? AND sent_at IS NULL
       AND ((category='update' AND ?=0) OR (category='deadline' AND ?=0))`,
      user.accountId, Number(body.updates), Number(body.deadlines),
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
    try {
      await sendMail(settings, job.id, {
          to: job.email,
          subject: change ? "Xác nhận email đăng nhập mới" : verify ? "Xác minh email VPay" : "Đặt lại mật khẩu VPay",
          text: change
            ? `Mở liên kết trong 30 phút để xác nhận địa chỉ email đăng nhập mới.\n${link}`
            : verify
            ? `Mở liên kết để xác minh email VPay trong 24 giờ.\n${link}`
            : `Mở liên kết để đặt mật khẩu mới cho VPay trong 30 phút.\n${link}`,
      });
      await run("UPDATE account_mail SET sent_at=? WHERE id=?", now(), job.id);
    } catch {
      await run("UPDATE account_mail SET next_attempt=? WHERE id=?",
        nextMailAttempt(claimed.attempts), job.id);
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
         FROM accounts a JOIN deals d ON d.id=? WHERE a.id=?`,
        claimed.deal, claimed.account_id,
      );
      const optedIn = recipient && (claimed.category === "deadline" ? recipient.notify_deadlines : recipient.notify_updates);
      const obsolete = !recipient ||
        (claimed.kind === "DeadlineReminder" &&
          (recipient.current_phase !== claimed.phase || Number(recipient.current_deadline) !== Number(claimed.deadline))) ||
        (claimed.kind === "EvidenceRequest" && !["Disputed", "ReturnDisputed", "ReturnRequired", "ReturnInspect"].includes(recipient.current_phase));
      if (!optedIn || !recipient.email_verified_at || obsolete) {
        await run("DELETE FROM transaction_mail WHERE id=?", id);
        return null;
      }
      return { ...claimed, email: recipient.email };
    });
    if (!job) return;
    const link = new URL(`/app/transactions/${encodeURIComponent(job.deal)}`, webOrigin);
    const message = job.kind === "DeadlineReminder" ? "Giao dịch có thời hạn sắp đến."
      : job.kind === "EvidenceRequest" ? "Hồ sơ có yêu cầu bổ sung bằng chứng."
      : phaseMessage[job.phase];
    try {
      await sendMail(settings, id, {
        to: job.email,
        subject: job.category === "deadline" ? "Nhắc thời hạn giao dịch VPay" : "Cập nhật giao dịch VPay",
        text: `${message}\nMở VPay để xem trạng thái mới nhất và thao tác cần thực hiện.\n${link}`,
      });
      await run("UPDATE transaction_mail SET sent_at=? WHERE id=?", now(), id);
    } catch {
      await run("UPDATE transaction_mail SET next_attempt=? WHERE id=?", nextMailAttempt(job.attempts), id);
    }
  }));
}
