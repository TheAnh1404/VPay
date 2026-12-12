import { randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { promisify } from "node:util";
import {
  digest,
  insist,
  integer,
  now,
  publicKey,
  secret,
  string,
  verifyMessage,
} from "./common.mjs";
import { all, atomic, isPostgres, jsonText, log, one, run } from "./db.mjs";
import { accountMailEnabled, accountMailId, queueAccountMail } from "./mail.mjs";
import { sendDealInvitationNotification } from "./notifications.mjs";

export const origin = () =>
  new URL(process.env.VPAY_ORIGIN || "http://localhost:3000").origin;
export const admin = (address) =>
  Boolean(address && address === process.env.VPAY_ADMIN_ADDRESS);
export const canAdmin = (user) => !user.accountId && admin(user.address);

export function ownsWallet(user, address) {
  return Boolean(address && (user.wallets ? user.wallets.includes(address) : user.address === address));
}

export function selectWallet(user, address) {
  if (!user.accountId) return user;
  insist(ownsWallet(user, address), 403, "Hãy chọn và xác nhận ví Varial cho giao dịch này", "WALLET_LINK_REQUIRED");
  return { ...user, address, disabled: Number(user.disabledWallets.includes(address)) };
}

export function walletScope(user, ...columns) {
  const wallet = user.accountId ? "IN (SELECT address FROM account_wallets WHERE account_id=?)" : "= ?";
  return {
    where: `(${columns.map((column) => `${column} ${wallet}`).join(" OR ")})`,
    args: columns.map(() => user.accountId ?? user.address ?? null),
  };
}

async function tradingRestriction(user) {
  if (user.accountId)
    return one("SELECT trading_restricted FROM accounts WHERE id=?", user.accountId);
  return one(
    `SELECT a.trading_restricted FROM account_wallets w
     JOIN accounts a ON a.id=w.account_id WHERE w.address=?`,
    user.address,
  );
}

export async function ensureTradingAllowed(user) {
  const row = await tradingRestriction(user);
  insist(!row?.trading_restricted, 403, "Tài khoản đang bị hạn chế tạo, tham gia và ký quỹ giao dịch mới", "ACCOUNT_TRADING_RESTRICTED");
}

export async function accountTradingRestricted(user) {
  return Boolean((await tradingRestriction(user))?.trading_restricted);
}

export async function operatorAccounts(query) {
  const search = "%" + (query.get("q") ?? "").trim().toLowerCase().slice(0, 254) + "%";
  const limit = integer(Number(query.get("limit") ?? 30), 1, 100);
  const offset = integer(Number(query.get("offset") ?? 0), 0, Number.MAX_SAFE_INTEGER);
  return all(
    `SELECT a.id,a.name,a.email,a.email_verified_at,a.trading_restricted,
       (SELECT count(*) FROM account_wallets w WHERE w.account_id=a.id) AS wallet_count
     FROM accounts a WHERE lower(a.name) LIKE ? OR a.email LIKE ? ORDER BY a.email LIMIT ? OFFSET ?`,
    search, search, limit, offset,
  );
}

export async function setAccountTradingRestriction(operator, accountId, body) {
  privileged(operator, true);
  insist(typeof body.restricted === "boolean", 400, "Trạng thái hạn chế không hợp lệ");
  const reason = string(body.reason, 1000);
  return atomic(async () => {
    const row = await one(
      "SELECT trading_restricted FROM accounts WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      string(accountId, 64),
    );
    insist(row, 404, "Không tìm thấy tài khoản");
    if (Boolean(row.trading_restricted) === body.restricted) return { ok: true };
    await run("UPDATE accounts SET trading_restricted=? WHERE id=?", Number(body.restricted), accountId);
    await log(null, operator.address, "AccountTradingRestrictionChanged", {
      accountId, restricted: body.restricted, reason,
    }, "staff");
    return { ok: true };
  });
}

const SESSION_AGE = 86400;
const ATTEMPT_WINDOW = 900;
const deriveKey = promisify(scrypt);
let passwordTasks = 0;

export function emailAddress(value) {
  const email = string(value, 254).toLowerCase();
  insist(
    /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email) &&
      email.indexOf("@") <= 64,
    400,
    "Địa chỉ email không hợp lệ",
  );
  return email;
}

function passwordValue(value, settingPassword = false) {
  insist(
    typeof value === "string" && [...value].length >= 9,
    settingPassword ? 400 : 401,
    settingPassword ? "Mật khẩu cần ít nhất 9 ký tự" : "Email hoặc mật khẩu không đúng",
  );
  return value;
}

async function passwordKey(password, salt) {
  insist(passwordTasks < 4, 429, "Hệ thống đang bận. Vui lòng thử lại sau.");
  passwordTasks += 1;
  try {
    return await deriveKey(password, Buffer.from(salt, "hex"), 32, {
      N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024,
    });
  } finally {
    passwordTasks -= 1;
  }
}

export function extractClientIp(req) {
  if (!req?.headers) return "fallback";
  if (process.env.VPAY_TRUST_PROXY?.trim() !== "1") return "fallback";
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp && isIP(realIp)) return realIp;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    for (let i = parts.length - 1; i >= 0; i--) {
      if (isIP(parts[i])) return parts[i];
    }
  }
  return "fallback";
}

export async function recordPasswordAttempt(
  identifier,
  limit,
  windowSeconds = ATTEMPT_WINDOW,
  message = "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau 15 phút.",
) {
  const row = await atomic(async () => {
    const time = now();
    await run("DELETE FROM password_attempts WHERE expires<=?", time);
    return one(
      `INSERT INTO password_attempts(identifier, attempts, expires) VALUES(?,1,?)
       ON CONFLICT(identifier) DO UPDATE SET attempts=password_attempts.attempts+1
       WHERE password_attempts.attempts<? RETURNING attempts`,
      identifier, time + windowSeconds, limit,
    );
  });
  insist(row, 429, message);
}

async function recordIpAttempt(action, reqOrIp, limit) {
  const ip =
    typeof reqOrIp === "string" && isIP(reqOrIp.trim())
      ? reqOrIp.trim()
      : extractClientIp(reqOrIp);
  await recordPasswordAttempt(
    `ip:${action}:${ip}`,
    limit,
    ATTEMPT_WINDOW,
    "Quá nhiều yêu cầu từ địa chỉ mạng này. Vui lòng thử lại sau 15 phút.",
  );
}

async function issueSession(address, accountId = null) {
  const token = secret();
  const time = now();
  await run("DELETE FROM sessions WHERE expires<=?", time);
  await run(
    "INSERT INTO sessions(hash,address,created,expires,account_id) VALUES(?,?,?,?,?)",
    digest(token), address, time, time + SESSION_AGE, accountId,
  );
  return token;
}

export async function registerAccount(body, reqOrIp = null) {
  insist(body.acceptPolicy === true, 400, "Cần đồng ý điều khoản sử dụng VPay");
  const email = emailAddress(body.email);
  const name = string(body.name, 80);
  const password = passwordValue(body.password, true);
  const salt = secret();
  const id = randomUUID();
  await recordIpAttempt("register", reqOrIp, 30);
  await recordPasswordAttempt(digest("register:" + email), 5);
  const hash = await passwordKey(password, salt);
  return atomic(async () => {
    const result = await run(
      `INSERT INTO accounts(id,email,name,salt,password_hash,policy_accepted_at,policy_version)
       VALUES(?,?,?,?,?,?,?) ON CONFLICT(email) DO NOTHING`,
      id, email, name, salt, hash.toString("hex"), now(), "testnet-1",
    );
    insist(result.changes, 409, "Email này đã được đăng ký. Vui lòng đăng nhập.");
    if (accountMailEnabled()) await queueAccountMail(id, "verify");
    const pendingInvites = await all(
      "SELECT id, seller, invite_token FROM deals WHERE invite_email_hash=? AND phase='AwaitingBuyer' AND invite_until>? AND invite_token IS NOT NULL",
      digest(email),
      now(),
    );
    for (const dealInvite of pendingInvites) {
      await sendDealInvitationNotification({
        dealId: dealInvite.id,
        sellerAddress: dealInvite.seller,
        targetEmail: email,
        token: dealInvite.invite_token,
      });
    }
    return issueSession(null, id);
  });
}

export async function loginAccount(body, reqOrIp = null) {
  const email = emailAddress(body.email);
  const password = passwordValue(body.password);
  const identifier = digest("login:" + email);
  await recordIpAttempt("login", reqOrIp, 25);
  await recordPasswordAttempt(identifier, 10);
  const row = await one("SELECT id,salt,password_hash FROM accounts WHERE email=?", email);
  const hash = await passwordKey(password, row?.salt ?? "00".repeat(32));
  const expected = Buffer.from(row?.password_hash ?? "00".repeat(32), "hex");
  insist(timingSafeEqual(hash, expected) && row, 401, "Email hoặc mật khẩu không đúng");
  return atomic(async () => {
    const current = await one(
      "SELECT password_hash FROM accounts WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      row.id,
    );
    insist(current?.password_hash === row.password_hash, 401, "Email hoặc mật khẩu không đúng");
    await run("DELETE FROM password_attempts WHERE identifier=?", identifier);
    return issueSession(null, row.id);
  });
}

export async function requestAccountVerification(user) {
  insist(user.accountId, 403, "Vui lòng đăng nhập bằng email");
  insist(accountMailEnabled(), 503, "Dịch vụ email VPay chưa được cấu hình");
  if (!user.email_verified_at) {
    await recordPasswordAttempt(digest("verify:" + user.accountId), 3);
    await queueAccountMail(user.accountId, "verify");
  }
  return { ok: true };
}

export async function changeAccountPassword(user, body) {
  insist(user.accountId, 403, "Vui lòng đăng nhập bằng email");
  const currentPassword = passwordValue(body.currentPassword);
  const password = passwordValue(body.password, true);
  insist(currentPassword !== password, 400, "Mật khẩu mới cần khác mật khẩu hiện tại");
  const attempt = digest("password-change:" + user.accountId);
  await recordPasswordAttempt(attempt, 5);
  const row = await one("SELECT salt,password_hash FROM accounts WHERE id=?", user.accountId);
  insist(row, 401, "Vui lòng đăng nhập lại");
  const currentHash = await passwordKey(currentPassword, row.salt);
  insist(timingSafeEqual(currentHash, Buffer.from(row.password_hash, "hex")), 401, "Mật khẩu hiện tại không đúng");
  const salt = secret();
  const hash = await passwordKey(password, salt);
  return atomic(async () => {
    const updated = await run(
      "UPDATE accounts SET salt=?,password_hash=? WHERE id=? AND password_hash=?",
      salt, hash.toString("hex"), user.accountId, row.password_hash,
    );
    insist(updated.changes, 409, "Mật khẩu đã thay đổi. Vui lòng đăng nhập lại");
    await run("DELETE FROM sessions WHERE account_id=?", user.accountId);
    await run("DELETE FROM account_mail WHERE account_id=? AND purpose IN ('reset','email_change')", user.accountId);
    await run("DELETE FROM password_attempts WHERE identifier=?", attempt);
    return issueSession(null, user.accountId);
  });
}

export async function requestAccountEmailChange(user, body) {
  insist(user.accountId, 403, "Vui lòng đăng nhập bằng email");
  insist(accountMailEnabled(), 503, "Dịch vụ email VPay chưa được cấu hình");
  const email = emailAddress(body.email);
  const password = passwordValue(body.currentPassword);
  insist(email !== user.email, 400, "Email mới cần khác email hiện tại");
  await recordPasswordAttempt(digest("email-change:" + user.accountId), 5);
  const row = await one("SELECT salt,password_hash,email FROM accounts WHERE id=?", user.accountId);
  insist(row, 401, "Vui lòng đăng nhập lại");
  const hash = await passwordKey(password, row.salt);
  insist(timingSafeEqual(hash, Buffer.from(row.password_hash, "hex")), 401, "Mật khẩu hiện tại không đúng");
  return atomic(async () => {
    const current = await one(
      "SELECT password_hash,email FROM accounts WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      user.accountId,
    );
    insist(current?.password_hash === row.password_hash && current.email === row.email,
      409, "Thông tin tài khoản đã thay đổi. Vui lòng đăng nhập lại.");
    insist(!(await one("SELECT id FROM accounts WHERE email=?", email)), 409, "Email đã được sử dụng");
    await run("DELETE FROM account_mail WHERE account_id=? AND purpose='email_change'", user.accountId);
    await queueAccountMail(user.accountId, "email_change", email);
    return { ok: true };
  });
}

export async function requestPasswordReset(body, reqOrIp = null) {
  insist(accountMailEnabled(), 503, "Dịch vụ email VPay chưa được cấu hình");
  const email = emailAddress(body.email);
  await recordIpAttempt("reset", reqOrIp, 15);
  await recordPasswordAttempt(digest("reset:" + email), 3);
  const account = await one("SELECT id FROM accounts WHERE email=?", email);
  if (account) await queueAccountMail(account.id, "reset");
  return { ok: true };
}

async function consumeAccountMail(id, purpose) {
  if (isPostgres()) {
    await one(
      `SELECT a.id FROM accounts a JOIN account_mail m ON m.account_id=a.id
       WHERE m.id=? AND m.purpose=? AND m.expires>? FOR UPDATE OF a`,
      id, purpose, now(),
    );
  }
  const entry = await one(
    "DELETE FROM account_mail WHERE id=? AND purpose=? AND expires>? RETURNING account_id,destination",
    id, purpose, now(),
  );
  insist(entry, 400, "Liên kết đã dùng, hết hạn hoặc không hợp lệ");
  return entry;
}

export async function verifyAccountEmail(body) {
  const id = accountMailId(body.token, "verify");
  return atomic(async () => {
    const { account_id: accountId } = await consumeAccountMail(id, "verify");
    await run(
      "UPDATE accounts SET email_verified_at=COALESCE(email_verified_at,?) WHERE id=?",
      now(), accountId,
    );
    await run("DELETE FROM account_mail WHERE account_id=? AND purpose='verify'", accountId);
    return { ok: true };
  });
}

export async function confirmAccountEmailChange(body) {
  const id = accountMailId(body.token, "email_change");
  return atomic(async () => {
    const { account_id: accountId, destination } = await consumeAccountMail(id, "email_change");
    insist(destination && !(await one("SELECT id FROM accounts WHERE email=?", destination)),
      409, "Email đã được sử dụng");
    await run("UPDATE accounts SET email=?,email_verified_at=? WHERE id=?", destination, now(), accountId);
    await run("DELETE FROM sessions WHERE account_id=?", accountId);
    await run("DELETE FROM account_mail WHERE account_id=?", accountId);
    return { ok: true };
  });
}

export async function resetPassword(body) {
  const id = accountMailId(body.token, "reset");
  const pending = await one("SELECT id FROM account_mail WHERE id=? AND expires>?", id, now());
  insist(pending, 400, "Liên kết đã dùng, hết hạn hoặc không hợp lệ");
  const password = passwordValue(body.password, true);
  const salt = secret();
  const hash = await passwordKey(password, salt);
  return atomic(async () => {
    const { account_id: accountId } = await consumeAccountMail(id, "reset");
    await run(
      `UPDATE accounts SET salt=?,password_hash=?,email_verified_at=COALESCE(email_verified_at,?) WHERE id=?`,
      salt, hash.toString("hex"), now(), accountId,
    );
    await run("DELETE FROM sessions WHERE account_id=?", accountId);
    await run("DELETE FROM account_mail WHERE account_id=?", accountId);
    return { ok: true };
  });
}

export async function challenge(address, linkSession = null) {
  publicKey(address);
  const id = secret(),
    expires = now() + 300;
  const message = [
    origin(),
    linkSession
      ? "Xác nhận ví này để dùng cho giao dịch và lưu vào lịch sử của tài khoản VPay đang đăng nhập."
      : "Đăng nhập VPay và đồng ý điều khoản thử nghiệm Stellar Testnet.",
    address,
    id,
    "Expires " + new Date(expires * 1000).toISOString(),
  ].join("\n");
  return atomic(async () => {
    await run("DELETE FROM challenges WHERE expires<=?", now());
    insist(
      (await one("SELECT count(*) AS n FROM challenges WHERE address=?", address))
        .n < 16,
      429,
      "Quá nhiều yêu cầu",
    );
    insist(
      (await one("SELECT count(*) AS n FROM challenges")).n < 10000,
      429,
      "Quá nhiều yêu cầu",
    );
    await run(
      "INSERT INTO challenges(id,address,message,expires,link_session) VALUES(?,?,?,?,?)",
      id,
      address,
      message,
      expires,
      linkSession,
    );
    return { id, message, expires };
  });
}
export async function login(body, accountSession = null) {
  return atomic(async () => {
    const row = await one(
      "SELECT * FROM challenges WHERE id=?",
      string(body.id, 64),
    );
    insist(
      row &&
        row.expires > now() &&
        row.link_session === (accountSession?.sessionHash ?? null) &&
        verifyMessage(row.address, row.message, body.signature),
      401,
      "Chữ ký hoặc yêu cầu đăng nhập không hợp lệ",
    );
    await run("DELETE FROM challenges WHERE id=?", row.id);
    if (accountSession) {
      const current = await one("SELECT account_id FROM sessions WHERE hash=? AND expires>?", accountSession.sessionHash, now());
      insist(current?.account_id === accountSession.accountId, 401, "Vui lòng đăng nhập lại");
      const account = await one("SELECT id,name FROM accounts WHERE id=?", current.account_id);
      await run(
        "INSERT INTO users(address,name,joined) VALUES(?,?,?) ON CONFLICT DO NOTHING",
        row.address, account.name, now(),
      );
      await run(
        "INSERT INTO account_wallets(address,account_id) VALUES(?,?) ON CONFLICT(address) DO NOTHING",
        row.address, account.id,
      );
      const owner = await one("SELECT account_id FROM account_wallets WHERE address=?", row.address);
      insist(owner?.account_id === account.id, 409, "Ví này đã được xác nhận bởi một tài khoản VPay khác");
      return { address: row.address };
    }
    await run(
      "INSERT INTO users(address,name,joined) VALUES(?,?,?) ON CONFLICT DO NOTHING",
      row.address,
      row.address.slice(0, 8),
      now(),
    );
    return { address: row.address, token: await issueSession(row.address) };
  });
}
export async function session(req) {
  const value = /(?:^|;\s*)vpay_session=([0-9a-f]{64})(?:;|$)/.exec(
    req.headers.get("cookie") || "",
  )?.[1];
  const sessionHash = value && digest(value);
  const identity =
    sessionHash &&
    (await one(
      `SELECT u.address,COALESCE(a.name,u.name) AS name,u.disabled,u.resolver,
              s.created AS authenticated,s.account_id,a.email,a.email_verified_at
       FROM sessions s LEFT JOIN accounts a ON a.id=s.account_id
       LEFT JOIN users u ON u.address=s.address
       WHERE s.hash=? AND s.expires>? AND (u.address IS NOT NULL OR a.id IS NOT NULL)`,
      sessionHash,
      now(),
    ));
  insist(identity, 401, "Vui lòng đăng nhập VPay");
  const { account_id: accountId, ...user } = identity;
  if (!accountId) return { ...user, accountId, sessionHash };
  const rows = await all(
    "SELECT w.address,u.disabled FROM account_wallets w JOIN users u ON u.address=w.address WHERE w.account_id=? ORDER BY w.address",
    accountId,
  );
  return {
    ...user, accountId, resolver: 0, sessionHash,
    wallets: rows.map((row) => row.address),
    disabledWallets: rows.filter((row) => row.disabled).map((row) => row.address),
  };
}
export function cookie(token) {
  return (
    "vpay_session=" +
    token +
    "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
    (token ? SESSION_AGE : 0) +
    (origin().startsWith("https:") ? "; Secure" : "")
  );
}
export function privileged(user, asAdmin) {
  insist(
    !user.disabled &&
      (asAdmin ? canAdmin(user) : user.resolver && !admin(user.address)),
    403,
    "Thiếu quyền vận hành",
  );
  insist(
    user.authenticated + 600 > now(),
    401,
    "Vui lòng ký lại yêu cầu đăng nhập để xác thực",
  );
}
export async function manageUser(user, body) {
  privileged(user, true);
  const reason = string(body.reason);
  publicKey(body.address);
  insist(body.address !== user.address, 409, "Cần tài khoản riêng");
  const target = await one("SELECT * FROM users WHERE address=?", body.address);
  insist(target, 404, "Không tìm thấy tài khoản");
  insist(
    typeof body.enabled === "boolean" &&
      ["account", "resolver"].includes(body.permission),
    400,
    "Tham số quyền không hợp lệ",
  );
  const col = body.permission === "account" ? "disabled" : "resolver";
  // Require reassignment on Stellar before removing an active resolver.
  if (!body.enabled && target.resolver)
    insist(
      !(await one(
        `SELECT hash FROM intents WHERE action='assign' AND ${jsonText("payload", "resolver")}=? AND status IN ('Prepared','Submitted','RecoveryRequired')`,
        body.address,
      )),
      409,
      "Đang đối soát phân công",
    );
  if (!body.enabled && target.resolver)
    insist(
      !(await one(
        "SELECT id FROM deals WHERE assigned=? AND phase NOT IN ('Released','Refunded','Split')",
        body.address,
      )),
      409,
      "Cần chuyển hồ sơ trên Stellar trước",
    );
  await run(
    "UPDATE users SET " + col + "=? WHERE address=?",
    Number(col === "disabled" ? !body.enabled : body.enabled),
    body.address,
  );
  await log(
    null,
    user.address,
    "UserPermission",
    {
      address: body.address,
      permission: body.permission,
      enabled: body.enabled,
      reason,
    },
    "staff",
  );
  return { ok: true };
}
