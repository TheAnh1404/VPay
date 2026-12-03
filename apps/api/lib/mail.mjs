import { createHmac } from "node:crypto";
import { all, one, run } from "./db.mjs";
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

export async function queueAccountMail(accountId, purpose) {
  const time = now();
  return run(
    "INSERT INTO account_mail(id,account_id,purpose,expires,next_attempt) VALUES(?,?,?,?,?)",
    secret(), accountId, purpose, time + (purpose === "verify" ? 86400 : 1800), time,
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
    `SELECT m.id,m.purpose,a.email FROM account_mail m JOIN accounts a ON a.id=m.account_id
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
    const link = new URL(verify ? "/verify-email" : "/reset-password", webOrigin);
    link.hash = `token=${job.id}.${proof(job.id, job.purpose, settings.tokenSecret)}`;
    try {
      const response = await fetch(settings.url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        headers: {
          "Authorization": `Bearer ${settings.relayToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": job.id,
        },
        body: JSON.stringify({
          to: job.email,
          subject: verify ? "Xác minh email VPay" : "Đặt lại mật khẩu VPay",
          text: verify
            ? `Mở liên kết để xác minh email VPay trong 24 giờ.\n${link}`
            : `Mở liên kết để đặt mật khẩu mới cho VPay trong 30 phút.\n${link}`,
        }),
      });
      if (!response.ok) throw new Error("Mail relay rejected the request");
      await run("UPDATE account_mail SET sent_at=? WHERE id=?", now(), job.id);
    } catch {
      await run("UPDATE account_mail SET next_attempt=? WHERE id=?",
        now() + Math.min(900, 30 * 2 ** Math.min(claimed.attempts, 5)), job.id);
    }
  }));
}
