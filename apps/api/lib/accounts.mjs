import {
  digest,
  insist,
  now,
  publicKey,
  secret,
  string,
  verifyMessage,
} from "./common.mjs";
import { atomic, log, one, run } from "./db.mjs";

export const origin = () =>
  new URL(process.env.VPAY_ORIGIN || "http://localhost:3000").origin;
export const admin = (address) =>
  Boolean(address && address === process.env.VPAY_ADMIN_ADDRESS);
export function challenge(address) {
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
  return atomic(() => {
    run("DELETE FROM challenges WHERE expires<=?", now());
    insist(
      one("SELECT count(*) AS n FROM challenges WHERE address=?", address).n <
        16,
      429,
      "Quá nhiều yêu cầu",
    );
    insist(
      one("SELECT count(*) AS n FROM challenges").n < 10000,
      429,
      "Quá nhiều yêu cầu",
    );
    run(
      "INSERT INTO challenges VALUES(?,?,?,?)",
      id,
      address,
      message,
      expires,
    );
    return { id, message, expires };
  });
}
export function login(body) {
  return atomic(() => {
    const row = one("SELECT * FROM challenges WHERE id=?", string(body.id, 64));
    insist(
      row &&
        row.expires > now() &&
        verifyMessage(row.address, row.message, body.signature),
      401,
      "Chữ ký hoặc yêu cầu đăng nhập không hợp lệ",
    );
    run("DELETE FROM challenges WHERE id=?", row.id);
    run(
      "INSERT OR IGNORE INTO users(address,name,joined) VALUES(?,?,?)",
      row.address,
      row.address.slice(0, 8),
      now(),
    );
    const token = secret();
    run("DELETE FROM sessions WHERE expires<=?", now());
    run(
      "INSERT INTO sessions VALUES(?,?,?,?)",
      digest(token),
      row.address,
      now(),
      now() + 86400,
    );
    return { address: row.address, token };
  });
}
export function session(req) {
  const value = /(?:^|;\s*)vpay_session=([0-9a-f]{64})(?:;|$)/.exec(
    req.headers.get("cookie") || "",
  )?.[1];
  const user =
    value &&
    one(
      "SELECT u.*,s.created AS authenticated FROM sessions s JOIN users u USING(address) WHERE hash=? AND expires>?",
      digest(value),
      now(),
    );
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
export function manageUser(user, body) {
  privileged(user, true);
  const reason = string(body.reason);
  publicKey(body.address);
  insist(body.address !== user.address, 409, "Cần tài khoản riêng");
  const target = one("SELECT * FROM users WHERE address=?", body.address);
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
      !one(
        "SELECT hash FROM intents WHERE action='assign' AND json_extract(payload,'$.resolver')=? AND status IN ('Prepared','Submitted','RecoveryRequired')",
        body.address,
      ),
      409,
      "Đang đối soát phân công",
    );
  if (!body.enabled && target.resolver)
    insist(
      !one(
        "SELECT id FROM deals WHERE assigned=? AND phase NOT IN ('Released','Refunded','Split')",
        body.address,
      ),
      409,
      "Cần chuyển hồ sơ trên Stellar trước",
    );
  run(
    "UPDATE users SET " + col + "=? WHERE address=?",
    Number(col === "disabled" ? !body.enabled : body.enabled),
    body.address,
  );
  log(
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
