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
export async function challenge(address) {
  publicKey(address);
  const id = secret(),
    expires = now() + 300;
  const message = [
    origin(),
    "Đăng nhập VPay và đồng ý điều khoản thử nghiệm Stellar Testnet.",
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
      "INSERT INTO challenges VALUES(?,?,?,?)",
      id,
      address,
      message,
      expires,
    );
    return { id, message, expires };
  });
}
export async function login(body) {
  return atomic(async () => {
    const row = await one(
      "SELECT * FROM challenges WHERE id=?",
      string(body.id, 64),
    );
    insist(
      row &&
        row.expires > now() &&
        verifyMessage(row.address, row.message, body.signature),
      401,
      "Chữ ký hoặc yêu cầu đăng nhập không hợp lệ",
    );
    await run("DELETE FROM challenges WHERE id=?", row.id);
    await run(
      "INSERT INTO users(address,name,joined) VALUES(?,?,?) ON CONFLICT DO NOTHING",
      row.address,
      row.address.slice(0, 8),
      now(),
    );
    const token = secret();
    await run("DELETE FROM sessions WHERE expires<=?", now());
    await run(
      "INSERT INTO sessions VALUES(?,?,?,?)",
      digest(token),
      row.address,
      now(),
      now() + 86400,
    );
    return { address: row.address, token };
  });
}
export async function session(req) {
  const value = /(?:^|;\s*)vpay_session=([0-9a-f]{64})(?:;|$)/.exec(
    req.headers.get("cookie") || "",
  )?.[1];
  const user =
    value &&
    (await one(
      "SELECT u.*,s.created AS authenticated FROM sessions s JOIN users u USING(address) WHERE hash=? AND expires>?",
      digest(value),
      now(),
    ));
  insist(user, 401, "Vui lòng kết nối Varial để đăng nhập");
  return { ...user, sessionHash: digest(value) };
}
export function cookie(token) {
  return (
    "vpay_session=" +
    token +
    "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
    (token ? 86400 : 0) +
    (origin().startsWith("https:") ? "; Secure" : "")
  );
}
export function privileged(user, asAdmin) {
  insist(
    !user.disabled &&
      (asAdmin ? admin(user.address) : user.resolver && !admin(user.address)),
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
