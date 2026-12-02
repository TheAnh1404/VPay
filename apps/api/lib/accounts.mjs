import { randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import {
  digest,
  insist,
  now,
  publicKey,
  secret,
  string,
  verifyMessage,
} from "./common.mjs";
import { atomic, jsonText, log, one, run } from "./db.mjs";

export const origin = () =>
  new URL(process.env.VPAY_ORIGIN || "http://localhost:3000").origin;
export const admin = (address) =>
  Boolean(address && address === process.env.VPAY_ADMIN_ADDRESS);
export const canAdmin = (user) => !user.accountId && admin(user.address);

const SESSION_AGE = 86400;
const ATTEMPT_WINDOW = 900;
const deriveKey = promisify(scrypt);
let passwordTasks = 0;

function emailAddress(value) {
  const email = string(value, 254).toLowerCase();
  insist(
    /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email) &&
      email.indexOf("@") <= 64,
    400,
    "Địa chỉ email không hợp lệ",
  );
  return email;
}

function passwordValue(value, registering = false) {
  const length = typeof value === "string" && value.length <= 256 ? [...value].length : 0;
  insist(
    length >= 15 && length <= 128,
    registering ? 400 : 401,
    registering ? "Mật khẩu cần từ 15 đến 128 ký tự" : "Email hoặc mật khẩu không đúng",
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

async function recordPasswordAttempt(identifier, limit) {
  const row = await atomic(async () => {
    const time = now();
    await run("DELETE FROM password_attempts WHERE expires<=?", time);
    return one(
      `INSERT INTO password_attempts(identifier, attempts, expires) VALUES(?,1,?)
       ON CONFLICT(identifier) DO UPDATE SET attempts=password_attempts.attempts+1
       WHERE password_attempts.attempts<? RETURNING attempts`,
      identifier, time + ATTEMPT_WINDOW, limit,
    );
  });
  insist(row, 429, "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau 15 phút.");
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

export async function registerAccount(body) {
  const email = emailAddress(body.email);
  const name = string(body.name, 80);
  const password = passwordValue(body.password, true);
  const salt = secret();
  const id = randomUUID();
  await recordPasswordAttempt(digest("register:" + email), 5);
  const hash = await passwordKey(password, salt);
  return atomic(async () => {
    const result = await run(
      "INSERT INTO accounts(id,email,name,salt,password_hash) VALUES(?,?,?,?,?) ON CONFLICT(email) DO NOTHING",
      id, email, name, salt, hash.toString("hex"),
    );
    insist(result.changes, 409, "Email này đã được đăng ký. Vui lòng đăng nhập.");
    return issueSession(null, id);
  });
}

export async function loginAccount(body) {
  const email = emailAddress(body.email);
  const password = passwordValue(body.password);
  const identifier = digest("login:" + email);
  await recordPasswordAttempt(identifier, 10);
  const row = await one("SELECT id,salt,password_hash FROM accounts WHERE email=?", email);
  const hash = await passwordKey(password, row?.salt ?? "00".repeat(32));
  const expected = Buffer.from(row?.password_hash ?? "00".repeat(32), "hex");
  insist(timingSafeEqual(hash, expected) && row, 401, "Email hoặc mật khẩu không đúng");
  return atomic(async () => {
    await run("DELETE FROM password_attempts WHERE identifier=?", identifier);
    return issueSession(null, row.id);
  });
}

export async function challenge(address, linkSession = null) {
  publicKey(address);
  const id = secret(),
    expires = now() + 300;
  const message = [
    origin(),
    linkSession
      ? "Liên kết hoặc xác thực lại ví cho tài khoản VPay đang đăng nhập."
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
      const account = await one("SELECT id,name,address FROM accounts WHERE id=?", current.account_id);
      insist(!account.address || account.address === row.address, 409, "Hãy chọn đúng ví đã liên kết với tài khoản VPay này");
      const owner = await one("SELECT id FROM accounts WHERE address=?", row.address);
      insist(!owner || owner.id === account.id, 409, "Ví này đã liên kết với một tài khoản VPay khác");
      await run(
        "INSERT INTO users(address,name,joined) VALUES(?,?,?) ON CONFLICT DO NOTHING",
        row.address, account.name, now(),
      );
      if (!account.address) {
        try {
          const linked = await run(
            "UPDATE accounts SET address=? WHERE id=? AND address IS NULL",
            row.address, account.id,
          );
          insist(linked.changes, 409, "Tài khoản đã liên kết ví. Vui lòng đăng nhập lại.");
        } catch (error) {
          insist(error?.code !== "23505", 409, "Ví này đã liên kết với một tài khoản VPay khác");
          throw error;
        }
        await run("UPDATE users SET name=? WHERE address=?", account.name, row.address);
        await run("DELETE FROM sessions WHERE account_id=?", account.id);
      } else {
        await run("DELETE FROM sessions WHERE hash=?", accountSession.sessionHash);
      }
      return { address: row.address, token: await issueSession(null, account.id) };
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
      `SELECT u.address,COALESCE(u.name,a.name) AS name,u.disabled,u.resolver,
              s.created AS authenticated,s.account_id,a.email
       FROM sessions s LEFT JOIN accounts a ON a.id=s.account_id
       LEFT JOIN users u ON u.address=COALESCE(s.address,a.address)
       WHERE s.hash=? AND s.expires>? AND (u.address IS NOT NULL OR a.id IS NOT NULL)`,
      sessionHash,
      now(),
    ));
  insist(identity, 401, "Vui lòng đăng nhập VPay");
  const { account_id: accountId, ...user } = identity;
  return { ...user, accountId, resolver: accountId ? 0 : user.resolver, sessionHash };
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
