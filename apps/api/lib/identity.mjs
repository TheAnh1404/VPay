import { randomUUID } from "node:crypto";
import { origin } from "./accounts.mjs";
import { ApiError, insist, now } from "./common.mjs";
import { all, atomic, log, one, run } from "./db.mjs";

function identityConfig() {
  const token = process.env.VPAY_IDENTITY_RELAY_TOKEN?.trim();
  if (!token || token.length < 32) return null;
  try {
    const relay = new URL(process.env.VPAY_IDENTITY_RELAY_URL);
    const hosted = new URL(process.env.VPAY_IDENTITY_HOSTED_ORIGIN);
    if ([relay, hosted].every((url) => url.protocol === "https:" && !url.username && !url.password))
      return { relay, hostedOrigin: hosted.origin, token };
  } catch {}
  return null;
}

const currentCheck = (accountId) => one(
  "SELECT * FROM identity_checks WHERE account_id=? ORDER BY attempt DESC LIMIT 1",
  accountId,
);

function identityView(check, settings) {
  return {
    enabled: Boolean(settings),
    status: check?.status ?? "NOT_STARTED",
    updatedAt: check?.updated ?? null,
  };
}

export async function identityStatus(user) {
  insist(user.accountId, 403, "Vui lòng đăng nhập bằng email để xác minh danh tính");
  return identityView(await currentCheck(user.accountId), identityConfig());
}

async function relayRequest(settings, action, check) {
  try {
    const response = await fetch(settings.relay, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: "Bearer " + settings.token, "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        reference: check.id,
        subject: check.account_id,
        ...(action === "start" ? { returnUrl: new URL("/app/settings", origin()).href } : {}),
      }),
    });
    if (!response.ok) throw new Error("Identity relay failed");
    const result = await response.json();
    if (result.reference !== check.id) throw new Error("Identity reference differs");
    return result;
  } catch {
    throw new ApiError(503, "Chưa kết nối được dịch vụ xác minh danh tính");
  }
}

export async function startIdentityCheck(user) {
  insist(user.accountId, 403, "Vui lòng đăng nhập bằng email để xác minh danh tính");
  insist(user.email_verified_at, 403, "Hãy xác minh email trước khi xác minh danh tính");
  const settings = identityConfig();
  insist(settings, 503, "Dịch vụ xác minh danh tính chưa được cấu hình");
  const check = await atomic(async () => {
    const previous = await currentCheck(user.accountId);
    if (previous && previous.status !== "REJECTED") return previous;
    const time = now();
    const id = randomUUID();
    await run(
      "INSERT INTO identity_checks(id,account_id,attempt,status,created,updated) VALUES(?,?,?,'PENDING',?,?) ON CONFLICT(account_id,attempt) DO NOTHING",
      id, user.accountId, (previous?.attempt ?? 0) + 1, time, time,
    );
    return currentCheck(user.accountId);
  });
  if (check.status !== "PENDING") return identityView(check, settings);
  const result = await relayRequest(settings, "start", check);
  let url;
  try {
    url = new URL(result.url);
  } catch {}
  insist(url && url.origin === settings.hostedOrigin && !url.username && !url.password,
    503, "Địa chỉ xác minh danh tính chưa hợp lệ");
  return { ...identityView(await currentCheck(user.accountId), settings), url: url.href };
}

export async function refreshIdentityCheck(user) {
  insist(user.accountId, 403, "Vui lòng đăng nhập bằng email để xác minh danh tính");
  const settings = identityConfig();
  insist(settings, 503, "Dịch vụ xác minh danh tính chưa được cấu hình");
  const check = await currentCheck(user.accountId);
  if (!check || check.status !== "PENDING") return identityView(check, settings);
  const result = await relayRequest(settings, "status", check);
  insist(["PENDING", "VERIFIED", "REJECTED"].includes(result.status), 503, "Kết quả xác minh chưa hợp lệ");
  if (result.status !== "PENDING") {
    await atomic(async () => {
      const updated = await run(
        "UPDATE identity_checks SET status=?,updated=? WHERE id=? AND status='PENDING'",
        result.status, now(), check.id,
      );
      if (updated.changes)
        await log(null, "identity-relay", "IdentityStatusUpdated", { check: check.id, status: result.status }, "staff");
    });
  }
  return identityView(await currentCheck(user.accountId), settings);
}

export async function adminIdentityChecks() {
  return all(
    `SELECT i.id,a.name,i.status,i.updated AS "updatedAt"
      FROM identity_checks i JOIN accounts a ON a.id=i.account_id
      WHERE NOT EXISTS (SELECT 1 FROM identity_checks j WHERE j.account_id=i.account_id AND j.attempt>i.attempt)
      ORDER BY i.updated DESC,i.id LIMIT 100`,
  );
}
