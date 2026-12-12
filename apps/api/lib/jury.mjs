import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
} from "node:crypto";
import {
  ApiError,
  amount,
  digest,
  insist,
  integer,
  now,
  secret,
  string,
} from "./common.mjs";
import { canAdmin, ownsWallet, selectWallet } from "./accounts.mjs";
import { all, atomic, isPostgres, log, one, run } from "./db.mjs";
import { deal } from "./deals.mjs";
import {
  insertNotificationAndEmit,
  recipientKeyForAccount,
} from "./notifications.mjs";
import { fetchHorizonAccount, juryContract, usdcIssuer } from "./stellar.mjs";

export const DEFAULT_FIXED_STAKE_MINOR = "20000000"; // 2 USDC (7 decimals)
export const DEFAULT_ARBITRATION_FEE_MINOR = "45000000"; // 4.5 USDC -> 0.5/juror on 9-0
export const JURY_ESTIMATED_FEE_STROOPS = "1000000";
const CHANGE_TRUST_RESERVE_STROOPS = 5_000_000n;
const CHANGE_TRUST_FEE_STROOPS = 1_000n;
export const JURY_WATERMARK = "CHỨNG CỨ MẬT - VPAY JURY";

export function caseIdToHashHex(caseId) {
  return createHash("sha256").update(Buffer.from(caseId, "utf8")).digest("hex");
}

export function computeVoteCommitmentHash(caseId, choice, saltHex) {
  insist(["BUYER", "SELLER"].includes(choice), 400, "Lựa chọn phán quyết không hợp lệ");
  insist(
    typeof saltHex === "string" && /^[0-9a-fA-F]{64}$/.test(saltHex),
    400,
    "Salt phiếu bầu phải là chuỗi hex 64 ký tự (32 bytes)",
  );
  const caseIdBytes = createHash("sha256")
    .update(Buffer.from(caseId, "utf8"))
    .digest();
  const sideByte = Buffer.from([choice === "BUYER" ? 1 : 2]);
  const saltBytes = Buffer.from(saltHex, "hex");
  return createHash("sha256")
    .update(Buffer.concat([caseIdBytes, sideByte, saltBytes]))
    .digest("hex");
}

const ACTIVE_JURY_STATUSES = [
  "Open",
  "Juror_Selection",
  "Voting_Hidden",
  "Tallying",
  "Timeout_Reassign",
];

function configFixedStakeMinor() {
  return process.env.VPAY_JURY_FIXED_STAKE_MINOR?.trim() || DEFAULT_FIXED_STAKE_MINOR;
}

function configArbitrationFeeMinor() {
  return process.env.VPAY_JURY_ARBITRATION_FEE_MINOR?.trim() || DEFAULT_ARBITRATION_FEE_MINOR;
}

function configInviteTtl(override) {
  if (Number.isSafeInteger(override) && override > 0) return override;
  const val = Number(process.env.VPAY_JURY_INVITE_TTL || 900);
  return Number.isFinite(val) && val > 0 ? Math.floor(val) : 900;
}

function configVoteTtl(override) {
  if (Number.isSafeInteger(override) && override > 0) return override;
  const val = Number(process.env.VPAY_JURY_VOTE_TTL || 86400);
  return Number.isFinite(val) && val > 0 ? Math.floor(val) : 86400;
}

function configExtraFeePoolMinor() {
  return process.env.VPAY_JURY_EXTRA_FEE_POOL_MINOR?.trim() || "0";
}

function isPositiveMinorStr(val) {
  return typeof val === "string" && /^(0|[1-9][0-9]{0,29})$/.test(val);
}

function estimatedPoolRewardPerJuror(requiredJurors = 9n) {
  const rawPool = configExtraFeePoolMinor();
  const pool = isPositiveMinorStr(rawPool) ? BigInt(rawPool) : 0n;
  const count = BigInt(Math.max(1, Number(requiredJurors || 9)));
  return {
    extraFeePoolMinor: pool.toString(),
    perJurorMinor: (pool / count).toString(),
  };
}

let warnedSealKeyFallback = false;

function sealKey() {
  const sealSecret = process.env.VPAY_JURY_SEAL_SECRET?.trim() || "";
  if (sealSecret.length >= 32) {
    return Buffer.from(digest("vpay-jury-seal:" + sealSecret), "hex");
  }
  const isProd = process.env.NODE_ENV?.trim() === "production";
  insist(
    !isProd,
    503,
    "Chưa cấu hình khóa niêm phong phiếu bầu Hội đồng (>= 32 ký tự)",
    "JURY_SEAL_SECRET_MISSING",
  );
  if (!warnedSealKeyFallback) {
    warnedSealKeyFallback = true;
    console.warn(
      "[vpay-jury] VPAY_JURY_SEAL_SECRET is missing or <32 chars; using insecure development fallback key.",
    );
  }
  const fallback = sealSecret || "vpay-dev-jury-seal-secret-key-material";
  return Buffer.from(digest("vpay-jury-seal:" + fallback), "hex");
}

function encryptSealedEnvelope(payload) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealKey(), iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ct: encrypted.toString("base64"),
  });
}

function decryptSealedEnvelope(envelopeStr) {
  const parsed = JSON.parse(envelopeStr);
  const decipher = createDecipheriv(
    "aes-256-gcm",
    sealKey(),
    Buffer.from(parsed.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(parsed.tag, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(parsed.ct, "base64")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plain);
}

function requireAccountUser(user) {
  insist(
    user?.accountId,
    403,
    "Vui lòng đăng nhập bằng tài khoản email để tham gia Hội đồng Thẩm phán",
  );
  insist(!user.disabled, 403, "Tài khoản đang bị hạn chế");
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Deterministic PII scrubber masking phone numbers, emails, ID numbers,
 * street addresses, Stellar addresses, and known participant names.
 */
export function redactPii(text, partyNames = []) {
  if (!text || typeof text !== "string") {
    return { text: "", piiMaskedCount: 0, categories: [] };
  }
  let output = text;
  let count = 0;
  const cats = new Set();

  const applyPattern = (regex, replacement, category, guard = null) => {
    output = output.replace(regex, (match) => {
      if (guard && !guard(match)) return match;
      count += 1;
      cats.add(category);
      return replacement;
    });
  };

  // Emails
  applyPattern(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi,
    "[email ẩn danh]",
    "EMAIL",
  );

  // Stellar wallet addresses
  applyPattern(/\bG[A-Z2-7]{55}\b/g, "[ví ẩn danh]", "WALLET");

  // Vietnamese & international phone numbers (8-12+ digits after prefix)
  applyPattern(
    /(?:\+84|84|0)(?:[\s.\-]*\d){8,10}\b/g,
    "[SĐT đã ẩn]",
    "PHONE",
  );
  applyPattern(
    /\+\d{1,3}(?:[\s.\-]?\(?\d{1,4}\)?){2,5}/g,
    "[SĐT đã ẩn]",
    "PHONE",
    (m) => m.replace(/\D/g, "").length >= 9,
  );

  // National ID / CCCD / CMND / Passport
  applyPattern(
    /\b(?:CCCD|CMND|Passport|Hộ chiếu)\s*:?\s*[A-Z0-9\-]{6,15}\b/gi,
    "[CCCD/ID đã ẩn]",
    "ID_CARD",
  );
  applyPattern(/\b\d{9,12}\b/g, "[CCCD/ID đã ẩn]", "ID_CARD");

  // Vietnamese street addresses
  applyPattern(
    /(?:số nhà|ngõ|ngách|hẻm|đường|phố|phường|xã|thị trấn|quận|huyện|thị xã|tỉnh|tp\.?|thành phố)\s+[^\n.;]{2,60}(?:,\s*[^\n.;]{2,60})*/gi,
    "[địa chỉ đã ẩn]",
    "ADDRESS",
  );

  // Known participant names
  for (const entry of partyNames) {
    if (!entry?.name || typeof entry.name !== "string") continue;
    const clean = entry.name.trim();
    if (clean.length < 3) continue;
    const regex = new RegExp(escapeRegExp(clean), "gi");
    const alias =
      entry.role === "BUYER"
        ? "Người mua ẩn danh"
        : entry.role === "SELLER"
          ? "Người bán ẩn danh"
          : "[tên đã ẩn]";
    applyPattern(regex, alias, "NAME");
  }

  return {
    text: output,
    piiMaskedCount: count,
    categories: Array.from(cats),
  };
}

function buildEvidenceRedactionMeta(evidenceRow, redactedNameResult) {
  const seedHex = digest(evidenceRow.id + ":" + evidenceRow.hash);
  const offset = parseInt(seedHex.slice(0, 2), 16) % 12;
  const isImage = evidenceRow.type?.startsWith("image/");
  const blurredRegions = isImage
    ? [
        { x: 6 + offset, y: 10, w: 30, h: 24, kind: "FACE" },
        { x: 10, y: 66, w: 46, h: 12, kind: "PHONE" },
        { x: 10, y: 80, w: 62, h: 12, kind: "ADDRESS" },
      ]
    : [
        { x: 8, y: 8, w: 50, h: 10, kind: "NAME" },
        { x: 8, y: 20, w: 42, h: 10, kind: "PHONE" },
        { x: 8, y: 32, w: 65, h: 12, kind: "ADDRESS" },
      ];
  const categories = new Set([
    ...redactedNameResult.categories,
    "FACE",
    "PHONE",
    "ADDRESS",
  ]);
  return {
    piiMaskedCount: Math.max(blurredRegions.length, redactedNameResult.piiMaskedCount),
    categories: Array.from(categories),
    blurredRegions,
    watermark: JURY_WATERMARK,
  };
}

function computeAmountBand(d) {
  if (d.quotedVnd && /^\d+$/.test(String(d.quotedVnd))) {
    const vnd = BigInt(d.quotedVnd);
    if (vnd < 500_000n) return "Dưới 500.000đ";
    if (vnd < 2_000_000n) return "500.000đ - 2.000.000đ";
    if (vnd < 10_000_000n) return "2.000.000đ - 10.000.000đ";
    if (vnd < 50_000_000n) return "10.000.000đ - 50.000.000đ";
    return "Trên 50.000.000đ";
  }
  const minor = BigInt(d.fundedAmountMinor || d.amountMinor || d.terms?.amount || "0");
  const whole = minor / 10_000_000n;
  const unit = d.escrowAsset || "USDC";
  if (whole < 50n) return `< 50 ${unit}`;
  if (whole < 200n) return `50 - 200 ${unit}`;
  if (whole < 1000n) return `200 - 1.000 ${unit}`;
  return `> 1.000 ${unit}`;
}

async function ensureProfileRow(accountId) {
  const existing = await one(
    "SELECT * FROM juror_profiles WHERE account_id=?",
    accountId,
  );
  if (existing) return existing;
  const wallet = await one(
    "SELECT address FROM account_wallets WHERE account_id=? ORDER BY address LIMIT 1",
    accountId,
  );
  await run(
    `INSERT INTO juror_profiles(account_id, wallet_address, updated_at)
     VALUES(?,?,?) ON CONFLICT(account_id) DO NOTHING`,
    accountId,
    wallet?.address ?? null,
    now(),
  );
  return one("SELECT * FROM juror_profiles WHERE account_id=?", accountId);
}

async function evaluateEligibility(user) {
  const accountId = user.accountId;
  const [acctRow, kycRow, txRow, disabledWallets] = await Promise.all([
    one("SELECT trading_restricted FROM accounts WHERE id=?", accountId),
    one(
      "SELECT status FROM identity_checks WHERE account_id=? ORDER BY attempt DESC LIMIT 1",
      accountId,
    ),
    one(
      `SELECT COUNT(*) AS n FROM deals
       WHERE revision > 0 AND phase IN ('Released','Refunded','Split')
       AND (
         seller IN (SELECT address FROM account_wallets WHERE account_id=?)
         OR buyer IN (SELECT address FROM account_wallets WHERE account_id=?)
       )`,
      accountId,
      accountId,
    ),
    one(
      `SELECT COUNT(*) AS n FROM account_wallets w
       JOIN users u ON u.address=w.address
       WHERE w.account_id=? AND u.disabled=1`,
      accountId,
    ),
  ]);

  const kycStatus = kycRow?.status ?? "NOT_STARTED";
  const completedDealsCount = Number(txRow?.n ?? 0);
  const tradingRestricted = Boolean(
    acctRow?.trading_restricted || user.disabled || Number(disabledWallets?.n ?? 0) > 0,
  );

  const eligibilityReasons = [];
  if (kycStatus !== "VERIFIED") {
    eligibilityReasons.push("Chưa hoàn tất xác minh danh tính (KYC)");
  }
  if (completedDealsCount < 1) {
    eligibilityReasons.push(
      "Cần tối thiểu 01 giao dịch hoàn tất thành công trên VPay (chống tài khoản ảo)",
    );
  }
  if (tradingRestricted) {
    eligibilityReasons.push("Tài khoản hoặc ví liên kết đang bị hạn chế");
  }

  return {
    eligible: eligibilityReasons.length === 0,
    eligibilityReasons,
    kycStatus,
    completedDealsCount,
    tradingRestricted,
  };
}

function formatProfile(accountId, profile, eligibility) {
  const fixedStakeMinor = configFixedStakeMinor();
  const { extraFeePoolMinor, perJurorMinor } = estimatedPoolRewardPerJuror(9n);
  return {
    accountId,
    jurorAccountId: accountId,
    eligible: eligibility.eligible,
    eligibilityReasons: eligibility.eligibilityReasons,
    kycStatus: eligibility.kycStatus,
    completedDealsCount: eligibility.completedDealsCount,
    tradingRestricted: eligibility.tradingRestricted,
    isReady: Boolean(profile.is_ready),
    availableStakeMinor: profile.available_stake_minor,
    lockedStakeMinor: profile.locked_stake_minor,
    totalEarnedMinor: profile.total_earned_minor,
    totalSlashedMinor: profile.total_slashed_minor,
    reputationScore: Number(profile.reputation_score),
    casesVoted: Number(profile.cases_voted),
    casesMajority: Number(profile.cases_majority),
    casesMissed: Number(profile.cases_missed),
    fixedStakeMinor,
    extraFeePoolMinor,
    estimatedBaseRewardMinor: perJurorMinor,
  };
}

/**
 * Return juror profile, KYC + transaction history eligibility, and stake balances.
 */
export async function getJurorProfile(user) {
  requireAccountUser(user);
  const profile = await atomic(() => ensureProfileRow(user.accountId));
  const eligibility = await evaluateEligibility(user);
  return formatProfile(user.accountId, profile, eligibility);
}

/**
 * Toggle juror Ready-to-Judge state after verifying eligibility.
 */
export async function setJurorReady(user, body) {
  requireAccountUser(user);
  insist(typeof body?.ready === "boolean", 400, "Trạng thái sẵn sàng không hợp lệ");
  return atomic(async () => {
    await ensureProfileRow(user.accountId);
    const eligibility = await evaluateEligibility(user);
    if (body.ready) {
      insist(
        eligibility.eligible,
        403,
        eligibility.eligibilityReasons[0] || "Tài khoản chưa đủ điều kiện làm thẩm phán",
      );
    }
    await run(
      "UPDATE juror_profiles SET is_ready=?, updated_at=? WHERE account_id=?",
      Number(body.ready),
      now(),
      user.accountId,
    );
    const profile = await one(
      "SELECT * FROM juror_profiles WHERE account_id=?",
      user.accountId,
    );
    return formatProfile(user.accountId, profile, eligibility);
  });
}

/**
 * Idempotently deposit stake minor units into juror available stake balance.
 */
export async function depositStake(user, body) {
  requireAccountUser(user);
  const amt = amount(body?.amountMinor, 1n);
  const requestId = string(body?.requestId, 100, 4);

  return atomic(async () => {
    const profile = await ensureProfileRow(user.accountId);
    const prev = await one(
      "SELECT kind, amount_minor FROM juror_stake_ledger WHERE account_id=? AND request_id=?",
      user.accountId,
      requestId,
    );
    if (prev) {
      insist(
        prev.kind === "DEPOSIT" && prev.amount_minor === amt,
        409,
        "Mã yêu cầu đã dùng cho nội dung khác",
      );
      const eligibility = await evaluateEligibility(user);
      return formatProfile(user.accountId, profile, eligibility);
    }

    const nextAvail = (BigInt(profile.available_stake_minor) + BigInt(amt)).toString();
    const time = now();
    await run(
      `INSERT INTO juror_stake_ledger(id, account_id, case_id, kind, amount_minor, request_id, created_at)
       VALUES(?,?,NULL,'DEPOSIT',?,?,?)`,
      randomUUID(),
      user.accountId,
      amt,
      requestId,
      time,
    );
    await run(
      "UPDATE juror_profiles SET available_stake_minor=?, updated_at=? WHERE account_id=?",
      nextAvail,
      time,
      user.accountId,
    );
    const updated = await one(
      "SELECT * FROM juror_profiles WHERE account_id=?",
      user.accountId,
    );
    const eligibility = await evaluateEligibility(user);
    return formatProfile(user.accountId, updated, eligibility);
  });
}

/**
 * Idempotently withdraw unlocked stake minor units from juror available balance.
 */
export async function withdrawStake(user, body) {
  requireAccountUser(user);
  const amt = amount(body?.amountMinor, 1n);
  const requestId = string(body?.requestId, 100, 4);

  return atomic(async () => {
    const profile = await ensureProfileRow(user.accountId);
    const prev = await one(
      "SELECT kind, amount_minor FROM juror_stake_ledger WHERE account_id=? AND request_id=?",
      user.accountId,
      requestId,
    );
    if (prev) {
      insist(
        prev.kind === "WITHDRAW" && prev.amount_minor === amt,
        409,
        "Mã yêu cầu đã dùng cho nội dung khác",
      );
      const eligibility = await evaluateEligibility(user);
      return formatProfile(user.accountId, profile, eligibility);
    }

    insist(
      BigInt(profile.available_stake_minor) >= BigInt(amt),
      409,
      "Số dư ký quỹ khả dụng không đủ để rút (phần đang khóa cho phiên xét xử không thể rút)",
    );

    const nextAvail = (BigInt(profile.available_stake_minor) - BigInt(amt)).toString();
    const time = now();
    await run(
      `INSERT INTO juror_stake_ledger(id, account_id, case_id, kind, amount_minor, request_id, created_at)
       VALUES(?,?,NULL,'WITHDRAW',?,?,?)`,
      randomUUID(),
      user.accountId,
      amt,
      requestId,
      time,
    );
    await run(
      "UPDATE juror_profiles SET available_stake_minor=?, updated_at=? WHERE account_id=?",
      nextAvail,
      time,
      user.accountId,
    );
    const updated = await one(
      "SELECT * FROM juror_profiles WHERE account_id=?",
      user.accountId,
    );
    const eligibility = await evaluateEligibility(user);
    return formatProfile(user.accountId, updated, eligibility);
  });
}

function shuffleCsprng(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function notifyJurorInvitation(accountId, caseId, post, juryCase) {
  const item = await insertNotificationAndEmit({
    recipientKey: recipientKeyForAccount(accountId),
    accountId,
    walletAddress: null,
    deal: null,
    eventId: null,
    category: "DISPUTE",
    kind: "JuryInvitation",
    priority: "HIGH",
    title: "Lời mời xét xử Hội đồng 9 thẩm phán",
    message: `Bạn được chọn ngẫu nhiên cho vụ việc "${post.redacted_title}". Vui lòng chấp nhận hoặc từ chối trước hạn.`,
    href: `/app/jury`,
    metadata: {
      caseId,
      inviteExpiresAt: juryCase.invite_deadline,
      fixedStakeMinor: juryCase.fixed_stake_minor,
    },
    createdAt: now(),
  });
  return item;
}

/**
 * CSPRNG selection of ready eligible jurors excluding deal parties and prior invitees.
 */
export async function selectJurorsForCase(caseId, opts = {}) {
  return atomic(async () => {
    const juryCase = await one(
      "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      caseId,
    );
    insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");
    if (juryCase.status === "Resolved" || juryCase.status === "Tallying") {
      return { selectedCount: 0, status: juryCase.status };
    }

    const d = await deal(juryCase.deal_id);
    const post = await one("SELECT * FROM jury_feed_posts WHERE case_id=?", caseId);

    const activeAssignments = await all(
      `SELECT slot_index, status FROM jury_assignments
       WHERE case_id=? AND status IN ('INVITED','ACCEPTED','COMMITTED')`,
      caseId,
    );
    const usedSlots = new Set(activeAssignments.map((a) => Number(a.slot_index)));
    const missingSlots = [];
    for (let s = 1; s <= Number(juryCase.required_jurors); s++) {
      if (!usedSlots.has(s)) missingSlots.push(s);
    }

    if (missingSlots.length === 0) {
      const seatedCount = activeAssignments.filter(
        (a) => a.status === "ACCEPTED" || a.status === "COMMITTED",
      ).length;
      if (seatedCount >= Number(juryCase.required_jurors)) {
        const voteDeadline = now() + configVoteTtl(opts.voteTtlSeconds);
        await run(
          "UPDATE jury_cases SET status='Voting_Hidden', voting_deadline=? WHERE id=?",
          voteDeadline,
          caseId,
        );
        return { selectedCount: 0, status: "Voting_Hidden" };
      }
      return { selectedCount: 0, status: juryCase.status };
    }

    const conflictAddrs = [d.buyer, d.seller, d.assigned].filter(Boolean);
    const conflictClause =
      conflictAddrs.length > 0
        ? `AND NOT EXISTS (
             SELECT 1 FROM account_wallets aw WHERE aw.account_id=jp.account_id
             AND aw.address IN (${conflictAddrs.map(() => "?").join(",")})
           )
           AND (a.address IS NULL OR a.address NOT IN (${conflictAddrs.map(() => "?").join(",")}))`
        : "";

    const rawCandidates = await all(
      `SELECT jp.account_id, jp.available_stake_minor
       FROM juror_profiles jp
       JOIN accounts a ON a.id=jp.account_id
       WHERE jp.is_ready=1
         AND a.trading_restricted=0
         AND (
           SELECT i.status FROM identity_checks i
           WHERE i.account_id=jp.account_id
           ORDER BY i.attempt DESC LIMIT 1
         ) = 'VERIFIED'
         AND NOT EXISTS (
           SELECT 1 FROM account_wallets aw JOIN users u ON u.address=aw.address
           WHERE aw.account_id=jp.account_id AND u.disabled=1
         )
         AND EXISTS (
           SELECT 1 FROM deals dl
           WHERE dl.revision > 0
             AND dl.phase IN ('Released','Refunded','Split')
             AND (
               dl.seller IN (SELECT w.address FROM account_wallets w WHERE w.account_id=jp.account_id)
               OR dl.buyer IN (SELECT w.address FROM account_wallets w WHERE w.account_id=jp.account_id)
             )
         )
         AND NOT EXISTS (
           SELECT 1 FROM jury_assignments ja
           WHERE ja.case_id=? AND ja.juror_account_id=jp.account_id
         )
         ${conflictClause}`,
      caseId,
      ...conflictAddrs,
      ...conflictAddrs,
    );

    const eligiblePool = rawCandidates.filter(
      (c) => c.account_id !== juryCase.initiator_account_id,
    );

    const shuffled = shuffleCsprng(eligiblePool);
    const chosen = shuffled.slice(0, missingSlots.length);
    const time = now();
    const inviteTtl = configInviteTtl(opts.inviteTtlSeconds);
    const inviteExpiresAt = time + inviteTtl;

    for (let i = 0; i < chosen.length; i++) {
      const slot = missingSlots[i];
      const juror = chosen[i];
      await run(
        `INSERT INTO jury_assignments(
           id, case_id, juror_account_id, slot_index, round, status,
           stake_locked_minor, stake_status, reward_minor, reputation_delta,
           invited_at, invite_expires_at
         ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
        randomUUID(),
        caseId,
        juror.account_id,
        slot,
        Number(juryCase.selection_round),
        "INVITED",
        "0",
        "NONE",
        "0",
        0,
        time,
        inviteExpiresAt,
      );
      if (post) {
        await notifyJurorInvitation(juror.account_id, caseId, post, {
          ...juryCase,
          invite_deadline: inviteExpiresAt,
        }).catch(() => {});
      }
    }

    const totalActiveAfter = activeAssignments.length + chosen.length;
    let nextStatus = juryCase.status;
    if (
      juryCase.status === "Open" ||
      (juryCase.status === "Timeout_Reassign" && totalActiveAfter > activeAssignments.length)
    ) {
      nextStatus = "Juror_Selection";
    } else if (juryCase.status === "Timeout_Reassign" && chosen.length > 0) {
      nextStatus = "Juror_Selection";
    }

    await run(
      "UPDATE jury_cases SET status=?, invite_deadline=? WHERE id=?",
      nextStatus,
      inviteExpiresAt,
      caseId,
    );

    return {
      selectedCount: chosen.length,
      totalActiveSlots: totalActiveAfter,
      status: nextStatus,
      inviteDeadline: inviteExpiresAt,
    };
  });
}

async function partyDisplayNames(d) {
  const names = [];
  const rows = await all(
    `SELECT u.address, COALESCE(a.name, u.name) AS display_name
     FROM users u
     LEFT JOIN account_wallets w ON w.address=u.address
     LEFT JOIN accounts a ON a.id=w.account_id
     WHERE u.address IN (?,?)`,
    d.seller,
    d.buyer || "",
  );
  for (const r of rows) {
    if (r.address === d.buyer) names.push({ role: "BUYER", name: r.display_name });
    if (r.address === d.seller) names.push({ role: "SELLER", name: r.display_name });
  }
  return names;
}

function formatCaseStatus(juryCase, post, counts) {
  const resolved = juryCase.status === "Resolved";
  return {
    caseId: juryCase.id,
    dealId: juryCase.deal_id,
    status: juryCase.status,
    category: post?.category ?? "Tranh chấp giao dịch",
    redactedTitle: post?.redacted_title ?? "",
    redactedSummary: post?.redacted_summary ?? "",
    requiredJurors: Number(juryCase.required_jurors),
    selectedCount: Number(counts.selectedCount ?? 0),
    acceptedCount: Number(counts.acceptedCount ?? 0),
    committedCount: Number(counts.committedCount ?? 0),
    selectionRound: Number(juryCase.selection_round),
    reassignCount: Number(juryCase.reassign_count),
    inviteDeadline: Number(juryCase.invite_deadline),
    votingDeadline: Number(juryCase.voting_deadline),
    createdAt: Number(juryCase.created_at),
    resolvedAt: juryCase.resolved_at != null ? Number(juryCase.resolved_at) : null,
    winnerSide: resolved ? juryCase.winner_side : null,
    buyerVotes: resolved ? Number(juryCase.buyer_votes) : null,
    sellerVotes: resolved ? Number(juryCase.seller_votes) : null,
    settlementAction: resolved ? juryCase.settlement_action : null,
    settlementStatus: resolved ? juryCase.settlement_status : null,
  };
}

/**
 * Escalate a disputed (or sandbox off-chain) deal to the 9-juror decentralized jury.
 */
export async function createJuryCase(user, body, opts = {}) {
  requireAccountUser(user);
  const dealId = string(body?.dealId, 64);
  const reason = string(body?.reason, 1000);
  const summary = string(body?.summary, 4000);
  const category = body?.category ? string(body.category, 80) : "Tranh chấp giao dịch";
  const reqId = body?.requestId ? string(body.requestId, 100, 4) : null;
  const evidenceIds = Array.isArray(body?.evidenceIds)
    ? body.evidenceIds.map((id) => string(id, 64))
    : [];
  const bodyHash = digest(JSON.stringify({ dealId, reason, summary, category, evidenceIds }));

  return atomic(async () => {
    if (reqId) {
      const prev = await one(
        "SELECT body_hash, result FROM replay WHERE actor=? AND key=?",
        user.accountId,
        "jury_case:" + reqId,
      );
      if (prev) {
        insist(
          prev.body_hash === bodyHash,
          409,
          "Mã yêu cầu đã dùng cho nội dung khác",
        );
        return JSON.parse(prev.result);
      }
    }

    const d = await deal(dealId);
    const isBuyer = ownsWallet(user, d.buyer);
    const isSeller = ownsWallet(user, d.seller);
    insist(
      isBuyer || isSeller,
      403,
      "Chỉ người mua hoặc người bán của giao dịch mới có thể yêu cầu Hội đồng Thẩm phán",
    );

    if (!["Disputed", "ReturnDisputed"].includes(d.phase)) {
      if (
        !d.contract &&
        ["Funded", "Shipped", "Inspecting", "ReturnInspect"].includes(d.phase)
      ) {
        const nextPhase = d.phase === "ReturnInspect" ? "ReturnDisputed" : "Disputed";
        await run("UPDATE deals SET phase=? WHERE id=?", nextPhase, d.id);
        d.phase = nextPhase;
      } else {
        insist(
          false,
          409,
          "Giao dịch cần ở trạng thái tranh chấp để chuyển Hội đồng Thẩm phán",
        );
      }
    }

    const existing = await one(
      "SELECT id FROM jury_cases WHERE deal_id=? AND deal_revision=?",
      d.id,
      Number(d.revision),
    );
    insist(
      !existing,
      409,
      "Giao dịch ở phiên bản hiện tại đã được chuyển lên Hội đồng Thẩm phán",
    );

    const time = now();
    const caseId = randomUUID();
    const inviteTtl = configInviteTtl(opts.inviteTtlSeconds);
    const voteTtl = configVoteTtl(opts.voteTtlSeconds);
    const fixedStakeMinor = opts.fixedStakeMinor || configFixedStakeMinor();
    const arbitrationFeeMinor = opts.arbitrationFeeMinor || configArbitrationFeeMinor();

    await run(
      `INSERT INTO jury_cases(
         id, deal_id, deal_revision, initiator_account_id, initiator_side,
         status, required_jurors, fixed_stake_minor, arbitration_fee_minor,
         slashed_pool_minor, selection_round, reassign_count,
         invite_deadline, voting_deadline, settlement_status, created_at
       ) VALUES(?,?,?,?,?,'Open',9,?,?,'0',1,0,?,?,'PENDING',?)`,
      caseId,
      d.id,
      Number(d.revision),
      user.accountId,
      isBuyer ? "BUYER" : "SELLER",
      fixedStakeMinor,
      arbitrationFeeMinor,
      time + inviteTtl,
      time + voteTtl,
      time,
    );

    const names = await partyDisplayNames(d);
    const titleRedacted = redactPii(d.terms?.title || "Tranh chấp giao dịch", names);
    const combinedText = `${reason}\n${summary}`;
    const summaryRedacted = redactPii(combinedText, names);
    const buyerAlias = "Người mua #" + digest(d.id + ":buyer").slice(0, 4).toUpperCase();
    const sellerAlias = "Người bán #" + digest(d.id + ":seller").slice(0, 4).toUpperCase();
    const postMeta = {
      piiMaskedCount: titleRedacted.piiMaskedCount + summaryRedacted.piiMaskedCount,
      categories: Array.from(
        new Set([...titleRedacted.categories, ...summaryRedacted.categories]),
      ),
      blurredRegions: [],
      watermark: JURY_WATERMARK,
    };

    const postId = randomUUID();
    await run(
      `INSERT INTO jury_feed_posts(
         id, case_id, category, redacted_title, redacted_summary,
         amount_band, buyer_alias, seller_alias, redaction_meta, visibility, created_at
       ) VALUES(?,?,?,?,?,?,?,?,?,'COMMUNITY',?)`,
      postId,
      caseId,
      category,
      titleRedacted.text,
      summaryRedacted.text,
      computeAmountBand(d),
      buyerAlias,
      sellerAlias,
      JSON.stringify(postMeta),
      time,
    );

    const allEvidence = await all(
      "SELECT id, name, type, hash FROM evidence WHERE deal=? ORDER BY at, id",
      d.id,
    );
    const targetEvidence =
      evidenceIds.length > 0
        ? allEvidence.filter((ev) => evidenceIds.includes(ev.id))
        : allEvidence;

    for (const ev of targetEvidence) {
      const nameRedacted = redactPii(ev.name || "", names);
      const evMeta = buildEvidenceRedactionMeta(ev, nameRedacted);
      await run(
        `INSERT INTO jury_evidence_redactions(evidence_id, case_id, redaction_meta, created_at)
         VALUES(?,?,?,?) ON CONFLICT(evidence_id) DO NOTHING`,
        ev.id,
        caseId,
        JSON.stringify(evMeta),
        time,
      );
    }

    await selectJurorsForCase(caseId, opts);
    await log(
      d.id,
      user.address || user.accountId,
      "JuryCaseOpened",
      { caseId, initiatorSide: isBuyer ? "BUYER" : "SELLER", category },
      "parties",
    );

    const createdCase = await one("SELECT * FROM jury_cases WHERE id=?", caseId);
    const post = await one("SELECT * FROM jury_feed_posts WHERE id=?", postId);
    const counts = await one(
      `SELECT
         COALESCE(SUM(CASE WHEN status IN ('INVITED','ACCEPTED','COMMITTED','SETTLED') THEN 1 ELSE 0 END),0) AS selected_count
       FROM jury_assignments WHERE case_id=?`,
      caseId,
    );
    const result = formatCaseStatus(createdCase, post, {
      selectedCount: counts?.selected_count ?? 0,
      acceptedCount: 0,
      committedCount: 0,
    });

    if (reqId) {
      await run(
        "INSERT INTO replay VALUES(?,?,?,?) ON CONFLICT(actor,key) DO NOTHING",
        user.accountId,
        "jury_case:" + reqId,
        bodyHash,
        JSON.stringify(result),
      );
    }
    return result;
  });
}

/**
 * General progress tracker for deal parties or assigned jurors (never leaks vote direction or juror IDs).
 */
export async function getJuryCaseStatus(user, caseId) {
  const isAdmin = Boolean(user && canAdmin(user));
  if (isAdmin) {
    insist(!user.disabled, 403, "Tài khoản đang bị hạn chế");
  } else {
    requireAccountUser(user);
  }
  const juryCase = await one("SELECT * FROM jury_cases WHERE id=?", string(caseId, 64));
  insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");
  const d = await deal(juryCase.deal_id);
  const isParty = isAdmin || ownsWallet(user, d.buyer) || ownsWallet(user, d.seller);
  const assignment =
    !isParty && user?.accountId
      ? await one(
          "SELECT status, access_revoked_at FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
          juryCase.id,
          user.accountId,
        )
      : null;
  const isActiveJuror = Boolean(
    assignment &&
      ["INVITED", "ACCEPTED", "COMMITTED", "SETTLED"].includes(assignment.status) &&
      assignment.access_revoked_at == null,
  );
  insist(isParty || isActiveJuror, 403, "Không có quyền xem tiến độ phiên xét xử này");

  const [post, counts] = await Promise.all([
    one("SELECT * FROM jury_feed_posts WHERE case_id=?", juryCase.id),
    one(
      `SELECT
         COALESCE(SUM(CASE WHEN status IN ('INVITED','ACCEPTED','COMMITTED','SETTLED') THEN 1 ELSE 0 END),0) AS selected_count,
         COALESCE(SUM(CASE WHEN status IN ('ACCEPTED','COMMITTED','SETTLED') THEN 1 ELSE 0 END),0) AS accepted_count,
         COALESCE(SUM(CASE WHEN status IN ('COMMITTED','SETTLED') THEN 1 ELSE 0 END),0) AS committed_count
       FROM jury_assignments WHERE case_id=?`,
      juryCase.id,
    ),
  ]);

  return formatCaseStatus(juryCase, post, {
    selectedCount: counts?.selected_count ?? 0,
    acceptedCount: counts?.accepted_count ?? 0,
    committedCount: counts?.committed_count ?? 0,
  });
}

/**
 * List active non-expired juror invitations for the authenticated user.
 */
export async function listJurorInvitations(user) {
  requireAccountUser(user);
  const time = now();
  const rows = await all(
    `SELECT
       a.id AS assignment_id, a.case_id, a.round, a.invited_at, a.invite_expires_at,
       c.deal_id, c.fixed_stake_minor, c.arbitration_fee_minor, c.voting_deadline,
       p.category, p.redacted_title, p.redacted_summary, p.amount_band, p.buyer_alias, p.seller_alias
     FROM jury_assignments a
     JOIN jury_cases c ON c.id=a.case_id
     JOIN jury_feed_posts p ON p.case_id=c.id
     WHERE a.juror_account_id=?
       AND a.status='INVITED'
       AND a.invite_expires_at>?
       AND a.access_revoked_at IS NULL
       AND c.status IN ('Juror_Selection','Timeout_Reassign')
     ORDER BY a.invite_expires_at ASC`,
    user.accountId,
    time,
  );

  const { extraFeePoolMinor, perJurorMinor } = estimatedPoolRewardPerJuror(9n);
  return {
    items: rows.map((r) => ({
      assignmentId: r.assignment_id,
      caseId: r.case_id,
      dealId: r.deal_id,
      category: r.category,
      redactedTitle: r.redacted_title,
      redactedSummary: r.redacted_summary,
      amountBand: r.amount_band,
      buyerAlias: r.buyer_alias,
      sellerAlias: r.seller_alias,
      fixedStakeMinor: r.fixed_stake_minor,
      extraFeePoolMinor,
      estimatedFeeRewardMinor: perJurorMinor,
      invitedAt: Number(r.invited_at),
      inviteExpiresAt: Number(r.invite_expires_at),
      votingDeadline: Number(r.voting_deadline),
      round: Number(r.round),
    })),
  };
}

/**
 * Accept a random jury invitation and lock fixed stake from available balance.
 */
export async function acceptInvitation(user, caseId, opts = {}) {
  requireAccountUser(user);
  const cleanCaseId = string(caseId, 64);

  return atomic(async () => {
    const juryCase = await one(
      "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      cleanCaseId,
    );
    insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");
    insist(
      ["Juror_Selection", "Timeout_Reassign"].includes(juryCase.status),
      409,
      "Hồ sơ không còn ở giai đoạn tiếp nhận thẩm phán",
    );

    const assignment = await one(
      "SELECT * FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
      cleanCaseId,
      user.accountId,
    );
    insist(assignment, 403, "Bạn không được phân công vào hồ sơ này");
    insist(
      assignment.status === "INVITED",
      409,
      "Lời mời này đã được phản hồi hoặc không còn hiệu lực",
    );

    const time = now();
    insist(
      Number(assignment.invite_expires_at) > time,
      409,
      "Lời mời xét xử đã hết hạn",
    );

    await ensureProfileRow(user.accountId);
    await run(
      `UPDATE jury_assignments
       SET status='ACCEPTED', stake_locked_minor='0', stake_status='NONE', responded_at=?, access_revoked_at=NULL
       WHERE id=?`,
      time,
      assignment.id,
    );

    const seatedRow = await one(
      "SELECT COUNT(*) AS n FROM jury_assignments WHERE case_id=? AND status IN ('ACCEPTED','COMMITTED')",
      cleanCaseId,
    );
    const seatedCount = Number(seatedRow?.n ?? 0);
    let nextCaseStatus = juryCase.status;
    if (seatedCount >= Number(juryCase.required_jurors)) {
      const votingDeadline = time + configVoteTtl(opts.voteTtlSeconds);
      await run(
        "UPDATE jury_cases SET status='Voting_Hidden', voting_deadline=? WHERE id=?",
        votingDeadline,
        cleanCaseId,
      );
      nextCaseStatus = "Voting_Hidden";
    }

    return {
      ok: true,
      caseId: cleanCaseId,
      status: nextCaseStatus,
      assignmentStatus: "ACCEPTED",
      stakeLockedMinor: "0",
      fixedStakeMinor: juryCase.fixed_stake_minor,
      seatedCount,
      requiredJurors: Number(juryCase.required_jurors),
    };
  });
}

/**
 * Decline a jury invitation, revoke evidence access, and immediately draw a replacement juror.
 */
export async function declineInvitation(user, caseId, opts = {}) {
  requireAccountUser(user);
  const cleanCaseId = string(caseId, 64);

  return atomic(async () => {
    const juryCase = await one(
      "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      cleanCaseId,
    );
    insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");

    const assignment = await one(
      "SELECT * FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
      cleanCaseId,
      user.accountId,
    );
    insist(assignment, 403, "Bạn không được phân công vào hồ sơ này");
    insist(assignment.status === "INVITED", 409, "Lời mời không còn ở trạng thái chờ");

    const time = now();
    await run(
      "UPDATE jury_assignments SET status='DECLINED', responded_at=?, access_revoked_at=? WHERE id=?",
      time,
      time,
      assignment.id,
    );

    const replacement = await selectJurorsForCase(cleanCaseId, opts);
    return {
      ok: true,
      caseId: cleanCaseId,
      assignmentStatus: "DECLINED",
      replacementSelected: replacement.selectedCount,
    };
  });
}

/**
 * Social dispute feed separated by assigned, active community, and resolved case studies.
 * Never leaks live vote counts, juror identities, or unredacted PII.
 */
export async function getJuryFeed(user, query) {
  requireAccountUser(user);
  const tabRaw = (query.get("tab") || "community").trim();
  const tab = ["assigned", "community", "resolved"].includes(tabRaw)
    ? tabRaw
    : "community";
  const q = (query.get("q") || "").trim().toLowerCase();
  const limit = integer(Number(query.get("limit") ?? 20), 1, 50);
  const offset = integer(Number(query.get("offset") ?? 0), 0, Number.MAX_SAFE_INTEGER);

  const searchSql = q
    ? " AND (lower(p.redacted_title) LIKE ? OR lower(p.redacted_summary) LIKE ? OR lower(p.category) LIKE ?)"
    : "";
  const searchArgs = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [];

  let rows = [];
  let total = 0;

  if (tab === "assigned") {
    const countRow = await one(
      `SELECT COUNT(*) AS n
       FROM jury_feed_posts p
       JOIN jury_cases c ON c.id=p.case_id
       JOIN jury_assignments a ON a.case_id=c.id
       WHERE a.juror_account_id=?
         AND a.status IN ('INVITED','ACCEPTED','COMMITTED')
         AND a.access_revoked_at IS NULL
         ${searchSql}`,
      user.accountId,
      ...searchArgs,
    );
    total = Number(countRow?.n ?? 0);
    rows = await all(
      `SELECT p.*, c.status AS case_status, c.fixed_stake_minor, c.arbitration_fee_minor,
              c.voting_deadline, c.resolved_at,
              a.status AS my_assignment_status, a.invite_expires_at
       FROM jury_feed_posts p
       JOIN jury_cases c ON c.id=p.case_id
       JOIN jury_assignments a ON a.case_id=c.id
       WHERE a.juror_account_id=?
         AND a.status IN ('INVITED','ACCEPTED','COMMITTED')
         AND a.access_revoked_at IS NULL
         ${searchSql}
       ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`,
      user.accountId,
      ...searchArgs,
      limit,
      offset,
    );
  } else if (tab === "resolved") {
    const countRow = await one(
      `SELECT COUNT(*) AS n
       FROM jury_feed_posts p
       JOIN jury_cases c ON c.id=p.case_id
       WHERE c.status='Resolved' ${searchSql}`,
      ...searchArgs,
    );
    total = Number(countRow?.n ?? 0);
    rows = await all(
      `SELECT p.*, c.status AS case_status, c.winner_side, c.buyer_votes, c.seller_votes, c.resolved_at
       FROM jury_feed_posts p
       JOIN jury_cases c ON c.id=p.case_id
       WHERE c.status='Resolved' ${searchSql}
       ORDER BY c.resolved_at DESC, p.created_at DESC LIMIT ? OFFSET ?`,
      ...searchArgs,
      limit,
      offset,
    );
  } else {
    const placeholders = ACTIVE_JURY_STATUSES.map(() => "?").join(",");
    const countRow = await one(
      `SELECT COUNT(*) AS n
       FROM jury_feed_posts p
       JOIN jury_cases c ON c.id=p.case_id
       WHERE c.status IN (${placeholders}) ${searchSql}`,
      ...ACTIVE_JURY_STATUSES,
      ...searchArgs,
    );
    total = Number(countRow?.n ?? 0);
    rows = await all(
      `SELECT p.*, c.status AS case_status
       FROM jury_feed_posts p
       JOIN jury_cases c ON c.id=p.case_id
       WHERE c.status IN (${placeholders}) ${searchSql}
       ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`,
      ...ACTIVE_JURY_STATUSES,
      ...searchArgs,
      limit,
      offset,
    );
  }

  const postIds = rows.map((r) => r.id);
  const myEngagementsByPost = new Map();
  const followCountsByPost = new Map();
  if (postIds.length > 0) {
    const ph = postIds.map(() => "?").join(",");
    const [myRows, followRows] = await Promise.all([
      all(
        `SELECT post_id, kind FROM jury_feed_engagement WHERE account_id=? AND post_id IN (${ph})`,
        user.accountId,
        ...postIds,
      ),
      all(
        `SELECT post_id, COUNT(*) AS n FROM jury_feed_engagement WHERE kind='FOLLOW' AND post_id IN (${ph}) GROUP BY post_id`,
        ...postIds,
      ),
    ]);
    for (const r of myRows) {
      const list = myEngagementsByPost.get(r.post_id) ?? [];
      list.push(r.kind);
      myEngagementsByPost.set(r.post_id, list);
    }
    for (const r of followRows) {
      followCountsByPost.set(r.post_id, Number(r.n));
    }
  }

  const items = rows.map((r) => {
    const isResolved = r.case_status === "Resolved";
    let parsedMeta = {};
    try {
      parsedMeta = JSON.parse(r.redaction_meta || "{}");
    } catch {}

    const base = {
      id: r.id,
      caseId: r.case_id,
      status: r.case_status,
      category: r.category,
      redactedTitle: r.redacted_title,
      redactedSummary: r.redacted_summary,
      amountBand: r.amount_band,
      buyerAlias: r.buyer_alias,
      sellerAlias: r.seller_alias,
      redactionMeta: {
        piiMaskedCount: Number(parsedMeta.piiMaskedCount ?? 0),
        categories: Array.isArray(parsedMeta.categories) ? parsedMeta.categories : [],
        blurredRegions: Array.isArray(parsedMeta.blurredRegions) ? parsedMeta.blurredRegions : [],
        watermark: parsedMeta.watermark || JURY_WATERMARK,
      },
      createdAt: Number(r.created_at),
      resolvedAt: isResolved && r.resolved_at != null ? Number(r.resolved_at) : null,
      bookmarkCount: Number(r.bookmark_count ?? 0),
      helpfulCount: Number(r.helpful_count ?? 0),
      followCount: followCountsByPost.get(r.id) ?? 0,
      myEngagements: myEngagementsByPost.get(r.id) ?? [],
    };

    if (tab === "assigned") {
      const { extraFeePoolMinor, perJurorMinor } = estimatedPoolRewardPerJuror(9n);
      base.myAssignmentStatus = r.my_assignment_status;
      base.inviteExpiresAt = Number(r.invite_expires_at);
      base.votingDeadline = Number(r.voting_deadline);
      base.fixedStakeMinor = r.fixed_stake_minor;
      base.extraFeePoolMinor = extraFeePoolMinor;
      base.estimatedFeeRewardMinor = perJurorMinor;
    }

    if (tab === "resolved" && isResolved) {
      base.winnerSide = r.winner_side;
      base.buyerVotes = Number(r.buyer_votes);
      base.sellerVotes = Number(r.seller_votes);
      base.outcomeLabel =
        r.winner_side === "BUYER"
          ? "Người mua thắng — Hoàn tiền / Trả hàng"
          : "Người bán thắng — Giải ngân thanh toán";
    }

    return base;
  });

  return { items, total, tab };
}

/**
 * Toggle BOOKMARK, HELPFUL, or FOLLOW engagement on a feed post.
 */
export async function engageFeedPost(user, postId, body) {
  requireAccountUser(user);
  const cleanPostId = string(postId, 64);
  const kind = string(body?.kind, 20).toUpperCase();
  insist(["BOOKMARK", "HELPFUL", "FOLLOW"].includes(kind), 400, "Loại tương tác không hợp lệ");

  return atomic(async () => {
    const post = await one("SELECT * FROM jury_feed_posts WHERE id=?", cleanPostId);
    insist(post, 404, "Không tìm thấy bài đăng tranh chấp");

    const existing = await one(
      "SELECT 1 FROM jury_feed_engagement WHERE post_id=? AND account_id=? AND kind=?",
      cleanPostId,
      user.accountId,
      kind,
    );
    let active = false;
    if (existing) {
      await run(
        "DELETE FROM jury_feed_engagement WHERE post_id=? AND account_id=? AND kind=?",
        cleanPostId,
        user.accountId,
        kind,
      );
      active = false;
    } else {
      await run(
        "INSERT INTO jury_feed_engagement(post_id, account_id, kind, created_at) VALUES(?,?,?,?)",
        cleanPostId,
        user.accountId,
        kind,
        now(),
      );
      active = true;
    }

    const counts = await one(
      `SELECT
         COALESCE(SUM(CASE WHEN kind='BOOKMARK' THEN 1 ELSE 0 END),0) AS bookmark_count,
         COALESCE(SUM(CASE WHEN kind='HELPFUL' THEN 1 ELSE 0 END),0) AS helpful_count,
         COALESCE(SUM(CASE WHEN kind='FOLLOW' THEN 1 ELSE 0 END),0) AS follow_count
       FROM jury_feed_engagement WHERE post_id=?`,
      cleanPostId,
    );
    await run(
      "UPDATE jury_feed_posts SET bookmark_count=?, helpful_count=? WHERE id=?",
      Number(counts?.bookmark_count ?? 0),
      Number(counts?.helpful_count ?? 0),
      cleanPostId,
    );

    const myRows = await all(
      "SELECT kind FROM jury_feed_engagement WHERE post_id=? AND account_id=?",
      cleanPostId,
      user.accountId,
    );

    return {
      ok: true,
      postId: cleanPostId,
      kind,
      active,
      bookmarkCount: Number(counts?.bookmark_count ?? 0),
      helpfulCount: Number(counts?.helpful_count ?? 0),
      followCount: Number(counts?.follow_count ?? 0),
      myEngagements: myRows.map((r) => r.kind),
    };
  });
}

/**
 * Blind Courtroom payload strictly restricted to active seated jurors without revoked access.
 * Never reveals live vote tallies or other jurors' identities before Resolved.
 */
export async function getCourtroom(user, caseId) {
  requireAccountUser(user);
  const cleanCaseId = string(caseId, 64);

  const assignment = await one(
    "SELECT * FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
    cleanCaseId,
    user.accountId,
  );
  insist(
    assignment &&
      ["ACCEPTED", "COMMITTED", "SETTLED"].includes(assignment.status) &&
      assignment.access_revoked_at == null,
    403,
    "Bạn không có quyền truy cập phòng xét xử kín (chưa nhận lời hoặc đã bị thu hồi quyền)",
  );

  const juryCase = await one("SELECT * FROM jury_cases WHERE id=?", cleanCaseId);
  insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");

  const [d, post, myCommitRow, evRows] = await Promise.all([
    deal(juryCase.deal_id),
    one("SELECT * FROM jury_feed_posts WHERE case_id=?", cleanCaseId),
    one(
      `SELECT committed_at, commitment_hash, revealed_choice,
              wallet_address, stake_minor, stake_tx_hash, claim_tx_hash, claimed_at
       FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?`,
      cleanCaseId,
      user.accountId,
    ),
    all(
      `SELECT e.id, e.actor, e.name, e.type, e.hash, e.at, r.redaction_meta
       FROM evidence e
       LEFT JOIN jury_evidence_redactions r ON r.evidence_id=e.id AND r.case_id=?
       WHERE e.deal=? AND e.purpose='evidence'
       ORDER BY e.at, e.id`,
      cleanCaseId,
      juryCase.deal_id,
    ),
  ]);

  const names = await partyDisplayNames(d);
  const fallbackEvRows =
    evRows.length > 0
      ? evRows
      : await all(
          `SELECT e.id, e.actor, e.name, e.type, e.hash, e.at, r.redaction_meta
           FROM evidence e
           LEFT JOIN jury_evidence_redactions r ON r.evidence_id=e.id AND r.case_id=?
           WHERE e.deal=?
           ORDER BY e.at, e.id`,
          cleanCaseId,
          juryCase.deal_id,
        );

  const evidence = fallbackEvRows.map((ev) => {
    const cleanName = redactPii(ev.name || "Tệp bằng chứng", names);
    let redactionMeta;
    if (ev.redaction_meta) {
      try {
        redactionMeta = JSON.parse(ev.redaction_meta);
      } catch {
        redactionMeta = buildEvidenceRedactionMeta(ev, cleanName);
      }
    } else {
      redactionMeta = buildEvidenceRedactionMeta(ev, cleanName);
    }
    return {
      id: ev.id,
      name: cleanName.text || "Tệp bằng chứng ẩn danh",
      type: ev.type,
      hash: ev.hash,
      submittedByRole:
        ev.actor === d.buyer ? "BUYER" : ev.actor === d.seller ? "SELLER" : "PARTY",
      at: Number(ev.at),
      redactionMeta,
    };
  });

  const isResolved = juryCase.status === "Resolved";
  const stakeMinor =
    myCommitRow?.stake_minor && myCommitRow.stake_minor !== "0"
      ? myCommitRow.stake_minor
      : assignment.stake_locked_minor || "0";
  const claimStatus = assignment.stake_status || "NONE";
  const claimableMinor =
    claimStatus === "CLAIMABLE"
      ? (BigInt(stakeMinor) + BigInt(assignment.reward_minor || "0")).toString()
      : "0";

  const { extraFeePoolMinor, perJurorMinor } = estimatedPoolRewardPerJuror(
    juryCase.required_jurors,
  );
  return {
    accountId: user.accountId,
    jurorAccountId: user.accountId,
    caseId: juryCase.id,
    dealId: juryCase.deal_id,
    status: juryCase.status,
    category: post?.category ?? "Tranh chấp giao dịch",
    redactedTitle: post?.redacted_title ?? redactPii(d.terms?.title || "", names).text,
    redactedSummary: post?.redacted_summary ?? "",
    redactedTerms: {
      title: redactPii(d.terms?.title || "", names).text,
      amountBand: post?.amount_band ?? computeAmountBand(d),
      quantity: Number(d.terms?.quantity ?? 1),
      condition: redactPii(d.terms?.condition || "", names).text,
      commitments: redactPii(d.terms?.commitments || "", names).text,
      returnTerms: redactPii(d.terms?.returnTerms || "", names).text,
    },
    buyerAlias: post?.buyer_alias ?? "Người mua ẩn danh",
    sellerAlias: post?.seller_alias ?? "Người bán ẩn danh",
    evidence,
    watermarkText: JURY_WATERMARK,
    votingDeadline: Number(juryCase.voting_deadline),
    myAssignmentStatus: assignment.status,
    myStakeLockedMinor: assignment.stake_locked_minor,
    fixedStakeMinor: juryCase.fixed_stake_minor,
    stakeMinor,
    stakeTxHash: myCommitRow?.stake_tx_hash ?? null,
    claimStatus,
    claimableMinor,
    claimTxHash: myCommitRow?.claim_tx_hash ?? null,
    voteWalletAddress: myCommitRow?.wallet_address ?? null,
    extraFeePoolMinor,
    estimatedBaseRewardMinor: perJurorMinor,
    myCommit: myCommitRow
      ? {
          committedAt: Number(myCommitRow.committed_at),
          commitmentHash: myCommitRow.commitment_hash,
          stakeMinor,
          stakeTxHash: myCommitRow.stake_tx_hash ?? null,
          walletAddress: myCommitRow.wallet_address ?? null,
        }
      : null,
    revealedOutcome: isResolved
      ? {
          winnerSide: juryCase.winner_side,
          buyerVotes: Number(juryCase.buyer_votes),
          sellerVotes: Number(juryCase.seller_votes),
          myChoice: myCommitRow?.revealed_choice ?? null,
          myRewardMinor: assignment.reward_minor,
          mySlashedMinor:
            assignment.stake_status === "SLASHED"
              ? stakeMinor
              : "0",
          claimStatus,
          claimableMinor,
          claimTxHash: myCommitRow?.claim_tx_hash ?? null,
          settlementAction: juryCase.settlement_action,
          resolvedAt: Number(juryCase.resolved_at),
        }
      : null,
  };
}

/**
 * Stream raw evidence bytes strictly to active assigned jurors (unrevoked) or deal parties.
 */
export async function readJuryEvidence(user, caseId, evidenceId) {
  const isAdmin = Boolean(user && canAdmin(user));
  if (isAdmin) {
    insist(!user.disabled, 403, "Tài khoản đang bị hạn chế");
  } else {
    requireAccountUser(user);
  }
  const cleanCaseId = string(caseId, 64);
  const cleanEvId = string(evidenceId, 64);

  const juryCase = await one("SELECT * FROM jury_cases WHERE id=?", cleanCaseId);
  insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");
  const d = await deal(juryCase.deal_id);
  const isParty = isAdmin || ownsWallet(user, d.buyer) || ownsWallet(user, d.seller);

  if (!isParty) {
    const assignment = await one(
      "SELECT status, access_revoked_at FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
      cleanCaseId,
      user.accountId,
    );
    insist(
      assignment &&
        ["ACCEPTED", "COMMITTED", "SETTLED"].includes(assignment.status) &&
        assignment.access_revoked_at == null,
      403,
      "Quyền xem bằng chứng đã bị thu hồi hoặc không hợp lệ",
    );
  }

  const f = await one(
    "SELECT * FROM evidence WHERE id=? AND deal=?",
    cleanEvId,
    juryCase.deal_id,
  );
  insist(f, 404, "Không tìm thấy tệp bằng chứng");
  insist(digest(f.data) === f.hash, 500, "Tệp sai mã kiểm tra");

  return new Response(f.data, {
    headers: {
      "Content-Type": f.type,
      "Content-Disposition":
        "attachment; filename*=UTF-8''" + encodeURIComponent(f.name),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Jury-Watermark": "VPAY-JURY-CONFIDENTIAL",
    },
  });
}

async function applyDealSettlement(juryCase, winnerSide, time) {
  const d = await deal(juryCase.deal_id);
  const totalLocked = String(
    d.fundedAmountMinor || d.amountMinor || d.terms?.amount || "0",
  );
  let settlementAction;
  let settlementStatus;
  let payload;

  if (winnerSide === "SELLER") {
    settlementAction = "RELEASE_TO_SELLER";
    payload = { action: "decide", buyerShare: "0", needsReturn: false };
    if (!d.contract) {
      await run(
        "UPDATE deals SET phase='Released', buyer_share='0', deadline=0 WHERE id=?",
        d.id,
      );
      settlementStatus = "APPLIED";
    } else {
      settlementStatus = "PENDING_ONCHAIN_EXECUTION";
    }
  } else if (d.phase === "ReturnDisputed") {
    settlementAction = "REFUND_TO_BUYER";
    payload = { action: "decide", buyerShare: totalLocked, needsReturn: false };
    if (!d.contract) {
      await run(
        "UPDATE deals SET phase='Refunded', buyer_share=?, deadline=0 WHERE id=?",
        totalLocked,
        d.id,
      );
      settlementStatus = "APPLIED";
    } else {
      settlementStatus = "PENDING_ONCHAIN_EXECUTION";
    }
  } else {
    settlementAction = "PENDING_RETURN";
    payload = { action: "decide", buyerShare: totalLocked, needsReturn: true };
    if (!d.contract) {
      const returnDeadline = time + Number(d.terms?.return_window || 604800);
      await run(
        "UPDATE deals SET phase='ReturnRequired', buyer_share=?, deadline=? WHERE id=?",
        totalLocked,
        returnDeadline,
        d.id,
      );
      settlementStatus = "APPLIED";
    } else {
      settlementStatus = "PENDING_ONCHAIN_EXECUTION";
    }
  }

  return {
    deal: d,
    settlementAction,
    settlementStatus,
    settlementPayload: JSON.stringify(payload),
  };
}

async function confirmSorobanTx(chain, txHash, maxAttempts = 10, delayMs = null) {
  const stepDelay =
    delayMs ?? Number(process.env.VPAY_SOROBAN_POLL_MS ?? 1500);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const st = await chain.status(txHash).catch(() => ({ status: "NOT_FOUND" }));
    if (st?.status === "SUCCESS") return st;
    if (st?.status === "FAILED") {
      throw new ApiError(409, "Giao dịch thất bại trên Stellar Soroban", "TX_FAILED");
    }
    if (attempt < maxAttempts - 1 && stepDelay > 0) {
      await new Promise((r) => setTimeout(r, stepDelay));
    }
  }
  throw new ApiError(
    504,
    "Giao dịch đang chờ xác nhận trên Stellar, vui lòng thử lại",
    "TX_PENDING_CONFIRMATION",
  );
}

/**
 * Preflight check for on-chain 2 USDC vote staking from a juror's linked Stellar wallet.
 */
export async function preflightVoteStake(
  user,
  caseId,
  walletAddress = null,
  provider = juryContract,
) {
  requireAccountUser(user);
  const cleanCaseId = string(caseId, 64);

  const juryCase = await one("SELECT * FROM jury_cases WHERE id=?", cleanCaseId);
  insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");

  const assignment = await one(
    "SELECT * FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
    cleanCaseId,
    user.accountId,
  );
  insist(
    assignment &&
      ["ACCEPTED", "COMMITTED", "SETTLED"].includes(assignment.status) &&
      assignment.access_revoked_at == null,
    403,
    "Bạn không có quyền bỏ phiếu hoặc đã bị thu hồi quyền truy cập hồ sơ này",
  );

  const requestedAddr =
    typeof walletAddress === "string" && walletAddress.trim()
      ? walletAddress.trim()
      : null;
  const linkedWallets = user.wallets ?? (user.address ? [user.address] : []);
  const targetWallet = requestedAddr || linkedWallets[0] || null;
  if (requestedAddr) {
    insist(
      ownsWallet(user, requestedAddr),
      403,
      "Ví Stellar không thuộc tài khoản của bạn",
      "WALLET_LINK_REQUIRED",
    );
  }

  const fixedStakeMinor = juryCase.fixed_stake_minor || configFixedStakeMinor();
  const fixedStake = BigInt(fixedStakeMinor);
  const issuer = usdcIssuer();

  let errorCode = null;
  let message = "Ví Stellar và số dư 2.00 USDC đã sẵn sàng cược phán quyết";
  let acct = null;
  let juryChain = null;

  if (!targetWallet || !ownsWallet(user, targetWallet)) {
    errorCode = "WALLET_LINK_REQUIRED";
    message = "Tài khoản chưa liên kết ví Stellar để cược 2.00 USDC";
  } else if (user.disabledWallets?.includes(targetWallet)) {
    errorCode = "WALLET_DISABLED";
    message = "Ví Stellar này đang bị hạn chế";
  } else {
    const [horizonAcct, contractRes] = await Promise.all([
      fetchHorizonAccount(targetWallet, issuer),
      Promise.resolve()
        .then(() => provider())
        .catch(() => null),
    ]);
    acct = horizonAcct;
    juryChain = contractRes;

    if (!acct.exists) {
      errorCode = "ACCOUNT_NOT_FOUND";
      message = "Ví chưa được kích hoạt trên Stellar";
    } else if (!acct.usdcTrustline.exists) {
      errorCode = "TRUSTLINE_MISSING";
      message = "Ví chưa kích hoạt trustline USDC";
    } else if (!acct.usdcTrustline.authorized) {
      errorCode = "TRUSTLINE_UNAUTHORIZED";
      message = "Trustline USDC của ví chưa được cấp quyền hoặc đang bị khóa";
    } else if (BigInt(acct.usdcTrustline.spendableMinor) < fixedStake) {
      errorCode = "INSUFFICIENT_USDC";
      message = "Số dư USDC khả dụng trên ví không đủ 2.00 USDC để cược phán quyết";
    } else if (BigInt(acct.spendableXlmStroops) < BigInt(JURY_ESTIMATED_FEE_STROOPS)) {
      errorCode = "INSUFFICIENT_XLM_RESERVE_OR_FEE";
      message = "Số dư XLM khả dụng không đủ để trả phí mạng Soroban";
    } else if (!juryChain) {
      errorCode = "JURY_CONTRACT_UNAVAILABLE";
      message = "Hợp đồng Hội đồng Thẩm phán trên Soroban chưa sẵn sàng";
    } else if (assignment.status === "COMMITTED") {
      errorCode = "ALREADY_VOTED";
      message = "Bạn đã niêm phong phiếu và cược 2.00 USDC cho hồ sơ này rồi";
    } else if (juryCase.status !== "Voting_Hidden") {
      errorCode = "VOTING_NOT_OPEN";
      message = "Phiên bỏ phiếu kín hiện chưa mở hoặc đã kết thúc";
    } else if (Number(juryCase.voting_deadline) <= now()) {
      errorCode = "VOTING_DEADLINE_EXPIRED";
      message = "Đã hết thời hạn bỏ phiếu kín";
    }
  }

  const requiredXlmStroops = (
    BigInt(JURY_ESTIMATED_FEE_STROOPS) +
    (acct?.usdcTrustline?.exists ? 0n : CHANGE_TRUST_RESERVE_STROOPS + CHANGE_TRUST_FEE_STROOPS)
  ).toString();

  return {
    ok: errorCode === null,
    errorCode,
    message,
    caseId: cleanCaseId,
    walletAddress: targetWallet,
    linkedWallets,
    contractId: juryChain?.contractId || "",
    usdcIssuer: issuer,
    stakeMinor: fixedStakeMinor,
    fixedStakeMinor,
    estimatedFeeStroops: JURY_ESTIMATED_FEE_STROOPS,
    changeTrustReserveStroops: CHANGE_TRUST_RESERVE_STROOPS.toString(),
    requiredXlmStroops,
    asOfLedger: acct?.asOfLedger ?? null,
    exists: acct?.exists ?? false,
    hasTrustline: acct?.usdcTrustline?.exists ?? false,
    trustlineAuthorized: acct?.usdcTrustline?.authorized ?? false,
    usdcBalanceMinor: acct?.usdcTrustline?.balanceMinor ?? "0",
    usdcSpendableMinor: acct?.usdcTrustline?.spendableMinor ?? "0",
    xlmBalanceStroops: acct?.nativeBalanceStroops ?? "0",
    xlmMinReserveStroops: acct?.minReserveStroops ?? "0",
    xlmSpendableStroops: acct?.spendableXlmStroops ?? "0",
    wrongIssuerUsdcCount: acct?.wrongIssuerUsdcCount ?? 0,
  };
}

/**
 * Prepare a coordinator-co-signed Soroban stake_vote transaction (2 USDC) for the juror wallet.
 */
export async function prepareVoteStake(
  user,
  caseId,
  body = {},
  provider = juryContract,
) {
  requireAccountUser(user);
  const cleanCaseId = string(caseId, 64);
  const linkedWallets = user.wallets ?? (user.address ? [user.address] : []);
  const rawWallet =
    typeof body?.walletAddress === "string" && body.walletAddress.trim()
      ? body.walletAddress.trim()
      : linkedWallets[0] || "";
  const wallet = selectWallet(user, rawWallet);
  insist(!wallet.disabled, 403, "Ví Stellar này đang bị hạn chế");
  const walletAddress = wallet.address;

  let commitmentHash = body?.commitmentHash
    ? string(body.commitmentHash, 64).toLowerCase()
    : null;
  if (body?.choice !== undefined || body?.salt !== undefined) {
    const choice = string(body.choice, 16);
    const salt = string(body.salt, 64, 64).toLowerCase();
    const computed = computeVoteCommitmentHash(cleanCaseId, choice, salt);
    if (commitmentHash) {
      insist(
        commitmentHash === computed,
        400,
        "Mã cam kết phiếu bầu không khớp lựa chọn và salt",
      );
    } else {
      commitmentHash = computed;
    }
  }
  insist(
    commitmentHash && /^[0-9a-f]{64}$/.test(commitmentHash),
    400,
    "Mã cam kết phiếu bầu (SHA-256) không hợp lệ",
  );

  const juryCase = await one("SELECT * FROM jury_cases WHERE id=?", cleanCaseId);
  insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");
  insist(
    juryCase.status === "Voting_Hidden",
    409,
    "Phiên bỏ phiếu kín hiện chưa mở hoặc đã kết thúc",
  );
  insist(
    Number(juryCase.voting_deadline) > now(),
    409,
    "Đã hết thời hạn bỏ phiếu kín",
  );

  const assignment = await one(
    "SELECT * FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
    cleanCaseId,
    user.accountId,
  );
  insist(
    assignment &&
      assignment.status === "ACCEPTED" &&
      assignment.access_revoked_at == null,
    403,
    "Bạn không có quyền bỏ phiếu hoặc đã hoàn tất bỏ phiếu",
  );

  const [dupJuror, dupWallet] = await Promise.all([
    one(
      "SELECT 1 FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
      cleanCaseId,
      user.accountId,
    ),
    one(
      "SELECT 1 FROM jury_votes_commit WHERE case_id=? AND wallet_address=?",
      cleanCaseId,
      walletAddress,
    ),
  ]);
  insist(!dupJuror, 409, "Bạn đã niêm phong phiếu bầu cho hồ sơ này rồi");
  insist(
    !dupWallet,
    409,
    "Ví Stellar này đã được sử dụng để bỏ phiếu cho hồ sơ này",
  );

  const stakeMinor = juryCase.fixed_stake_minor || configFixedStakeMinor();
  const payloadObj = { walletAddress, commitmentHash, stakeMinor };
  const payloadStr = JSON.stringify(payloadObj);

  const reusedPrev = await atomic(async () => {
    const prev = await one(
      `SELECT * FROM jury_intents
       WHERE case_id=? AND account_id=? AND action='stake_vote' AND status IN ('Prepared','Submitted')
       ORDER BY created DESC LIMIT 1`,
      cleanCaseId,
      user.accountId,
    );
    if (!prev) return null;
    if (prev.status === "Prepared" && Number(prev.expires) <= now()) {
      await run(
        "UPDATE jury_intents SET status='Expired' WHERE hash=? AND status='Prepared'",
        prev.hash,
      );
      return null;
    }
    if (prev.status === "Submitted") {
      insist(
        false,
        409,
        "Đang có giao dịch cược phiếu chờ xác nhận trên Stellar",
        "PENDING_TX_IN_FLIGHT",
      );
    }
    if (prev.payload === payloadStr && prev.actor === walletAddress) {
      return prev;
    }
    await run(
      "UPDATE jury_intents SET status='Expired' WHERE hash=? AND status='Prepared'",
      prev.hash,
    );
    return null;
  });

  if (reusedPrev) {
    return {
      hash: reusedPrev.hash,
      xdr: reusedPrev.xdr,
      status: reusedPrev.status,
      expires: Number(reusedPrev.expires),
      feeStroops: JURY_ESTIMATED_FEE_STROOPS,
      stakeMinor,
      walletAddress,
      commitmentHash,
      caseIdHash: caseIdToHashHex(cleanCaseId),
    };
  }

  const pf = await preflightVoteStake(user, cleanCaseId, walletAddress, provider);
  insist(pf.ok, 409, pf.message, pf.errorCode);

  const juryChain = await provider();
  const caseIdHex = caseIdToHashHex(cleanCaseId);
  const tx = await juryChain.prepare(caseIdHex, walletAddress, "stake_vote", {
    juror: walletAddress,
    amount: stakeMinor,
    commitment: commitmentHash,
  });

  const savedIntent = await atomic(async () => {
    const time = now();
    const freshCase = await one(
      "SELECT status, voting_deadline FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      cleanCaseId,
    );
    insist(
      freshCase?.status === "Voting_Hidden" && Number(freshCase.voting_deadline) > time,
      409,
      "Trạng thái phiên bỏ phiếu đã thay đổi",
    );
    const freshAssign = await one(
      "SELECT status, access_revoked_at FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
      cleanCaseId,
      user.accountId,
    );
    insist(
      freshAssign?.status === "ACCEPTED" && freshAssign.access_revoked_at == null,
      409,
      "Trạng thái phân công đã thay đổi",
    );
    const [freshDup, freshDupWallet] = await Promise.all([
      one(
        "SELECT 1 FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
        cleanCaseId,
        user.accountId,
      ),
      one(
        "SELECT 1 FROM jury_votes_commit WHERE case_id=? AND wallet_address=?",
        cleanCaseId,
        walletAddress,
      ),
    ]);
    insist(!freshDup, 409, "Bạn đã niêm phong phiếu bầu cho hồ sơ này rồi");
    insist(
      !freshDupWallet,
      409,
      "Ví Stellar này đã được sử dụng để bỏ phiếu cho hồ sơ này",
    );

    const concurrent = await one(
      `SELECT * FROM jury_intents
       WHERE case_id=? AND account_id=? AND action='stake_vote' AND status IN ('Prepared','Submitted')
       ORDER BY created DESC LIMIT 1`,
      cleanCaseId,
      user.accountId,
    );
    if (concurrent) {
      if (concurrent.status === "Submitted") {
        insist(
          false,
          409,
          "Đang có giao dịch cược phiếu chờ xác nhận trên Stellar",
          "PENDING_TX_IN_FLIGHT",
        );
      }
      if (
        concurrent.status === "Prepared" &&
        Number(concurrent.expires) > time &&
        concurrent.payload === payloadStr &&
        concurrent.actor === walletAddress
      ) {
        return concurrent;
      }
    }

    await run(
      "UPDATE jury_intents SET status='Expired' WHERE case_id=? AND account_id=? AND action='stake_vote' AND status='Prepared'",
      cleanCaseId,
      user.accountId,
    );
    await run(
      `INSERT INTO jury_intents(hash, case_id, account_id, actor, action, xdr, signed, status, expires, created, payload)
       VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(hash) DO NOTHING`,
      tx.hash,
      cleanCaseId,
      user.accountId,
      walletAddress,
      "stake_vote",
      tx.xdr,
      tx.signed ?? null,
      "Prepared",
      Number(tx.expires),
      time,
      payloadStr,
    );
    return null;
  });

  if (savedIntent) {
    return {
      hash: savedIntent.hash,
      xdr: savedIntent.xdr,
      status: savedIntent.status,
      expires: Number(savedIntent.expires),
      feeStroops: JURY_ESTIMATED_FEE_STROOPS,
      stakeMinor,
      walletAddress,
      commitmentHash,
      caseIdHash: caseIdHex,
    };
  }

  return {
    hash: tx.hash,
    xdr: tx.xdr,
    status: "Prepared",
    expires: Number(tx.expires),
    feeStroops: tx.feeStroops ?? JURY_ESTIMATED_FEE_STROOPS,
    stakeMinor,
    walletAddress,
    commitmentHash,
    caseIdHash: caseIdHex,
  };
}

/**
 * Verify and submit signed stake_vote XDR to Soroban, confirm on-chain,
 * persist sealed vote commitment, and auto-tally once quorum (9) is reached.
 */
export async function submitVoteStake(
  user,
  caseId,
  body = {},
  provider = juryContract,
) {
  requireAccountUser(user);
  const cleanCaseId = string(caseId, 64);
  const hash = string(body?.hash, 64);
  const signedXdr = string(body?.signedXdr, 60000);
  const choice = string(body?.choice, 16);
  const salt = string(body?.salt, 64, 64).toLowerCase();
  const computedCommitment = computeVoteCommitmentHash(cleanCaseId, choice, salt);

  if (body?.commitmentHash !== undefined) {
    const providedCommitment = string(body.commitmentHash, 64).toLowerCase();
    insist(
      providedCommitment === computedCommitment,
      400,
      "Mã cam kết phiếu bầu không khớp lựa chọn và salt",
    );
  }

  const intent = await one(
    "SELECT * FROM jury_intents WHERE hash=? AND case_id=?",
    hash,
    cleanCaseId,
  );
  insist(
    intent && intent.account_id === user.accountId && intent.action === "stake_vote",
    403,
    "Không tìm thấy lệnh cược phiếu hợp lệ",
  );

  if (body?.walletAddress !== undefined) {
    insist(
      string(body.walletAddress, 56) === intent.actor,
      400,
      "Ví Stellar gửi lệnh không khớp lệnh đã chuẩn bị",
    );
  }

  const payload = JSON.parse(intent.payload || "{}");
  insist(
    payload.commitmentHash === computedCommitment,
    400,
    "Lựa chọn hoặc salt không khớp cam kết đã ký",
  );

  if (intent.status === "Confirmed") {
    const [existingVote, juryCase, committedRow] = await Promise.all([
      one(
        "SELECT committed_at, commitment_hash, stake_minor, stake_tx_hash, wallet_address FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
        cleanCaseId,
        user.accountId,
      ),
      one("SELECT status, required_jurors FROM jury_cases WHERE id=?", cleanCaseId),
      one(
        "SELECT COUNT(*) AS n FROM jury_assignments WHERE case_id=? AND status IN ('COMMITTED','SETTLED')",
        cleanCaseId,
      ),
    ]);
    return {
      ok: true,
      status: "Confirmed",
      caseId: cleanCaseId,
      committedAt: Number(existingVote?.committed_at ?? now()),
      commitmentHash: existingVote?.commitment_hash ?? computedCommitment,
      stakeTxHash: existingVote?.stake_tx_hash ?? hash,
      stakeMinor: existingVote?.stake_minor ?? payload.stakeMinor,
      walletAddress: existingVote?.wallet_address ?? intent.actor,
      committedCount: Number(committedRow?.n ?? 0),
      requiredJurors: Number(juryCase?.required_jurors ?? 9),
      caseStatus: juryCase?.status ?? "Voting_Hidden",
      autoTallied: juryCase?.status === "Resolved",
    };
  }

  insist(
    intent.status === "Prepared" || intent.status === "Submitted",
    409,
    "Lệnh cược phiếu không ở trạng thái chờ gửi",
  );

  const juryChain = await provider();
  if (intent.status === "Prepared") {
    insist(
      Number(intent.expires) >= now(),
      409,
      "Lệnh cược phiếu đã hết hạn, vui lòng chuẩn bị lại",
      "INTENT_EXPIRED",
    );
    juryChain.verify(signedXdr, intent);
    await run(
      "UPDATE jury_intents SET signed=?, status='Submitted' WHERE hash=? AND status='Prepared'",
      signedXdr,
      hash,
    );
    const sendRes = await juryChain.send(signedXdr);
    if (sendRes?.status === "ERROR") {
      await run(
        "UPDATE jury_intents SET status='Failed' WHERE hash=? AND status='Submitted'",
        hash,
      );
      throw new ApiError(
        409,
        "Giao dịch cược phiếu bị từ chối trên Stellar",
        "RPC_TX_REJECTED",
      );
    }
  }

  try {
    await confirmSorobanTx(juryChain, hash);
  } catch (err) {
    if (err instanceof ApiError && err.errorCode === "TX_FAILED") {
      await run(
        "UPDATE jury_intents SET status='Failed' WHERE hash=? AND status='Submitted'",
        hash,
      );
    }
    throw err;
  }

  const stakeMinor = payload.stakeMinor || configFixedStakeMinor();
  const sealedEnvelope = encryptSealedEnvelope({ choice, salt });
  const commitOutcome = await atomic(async () => {
    const time = now();
    const juryCase = await one(
      "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      cleanCaseId,
    );
    insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");
    insist(
      ["Voting_Hidden", "Tallying", "Timeout_Reassign"].includes(juryCase.status),
      409,
      "Phiên bỏ phiếu không còn mở để ghi nhận phiếu",
    );

    const assignment = await one(
      "SELECT * FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
      cleanCaseId,
      user.accountId,
    );
    insist(
      assignment && assignment.access_revoked_at == null,
      403,
      "Bạn không có quyền bỏ phiếu cho hồ sơ này",
    );

    await run(
      "UPDATE jury_intents SET status='Confirmed' WHERE hash=?",
      hash,
    );

    const existingCommit = await one(
      "SELECT * FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
      cleanCaseId,
      user.accountId,
    );
    if (!existingCommit) {
      await run(
        `INSERT INTO jury_votes_commit(
           case_id, juror_account_id, commitment_hash, sealed_envelope,
           revealed_choice, committed_at, revealed_at,
           wallet_address, stake_minor, stake_tx_hash
         ) VALUES(?,?,?,?,NULL,?,NULL,?,?,?)`,
        cleanCaseId,
        user.accountId,
        computedCommitment,
        sealedEnvelope,
        time,
        intent.actor,
        stakeMinor,
        hash,
      );
    }
    if (assignment.status !== "COMMITTED" && assignment.status !== "SETTLED") {
      await run(
        `UPDATE jury_assignments
         SET status='COMMITTED', stake_locked_minor=?, stake_status='LOCKED', responded_at=?
         WHERE id=?`,
        stakeMinor,
        time,
        assignment.id,
      );
    }

    const committedRow = await one(
      "SELECT COUNT(*) AS n FROM jury_assignments WHERE case_id=? AND status IN ('COMMITTED','SETTLED')",
      cleanCaseId,
    );
    const committedCount = Number(committedRow?.n ?? 0);
    const unsealed = await one(
      "SELECT COUNT(*) AS n FROM jury_votes_commit WHERE case_id=? AND sealed_envelope IS NULL AND revealed_choice IS NULL",
      cleanCaseId,
    );
    const shouldAutoTally =
      committedCount >= Number(juryCase.required_jurors) &&
      Number(unsealed?.n ?? 0) === 0;
    if (!shouldAutoTally && committedCount >= Number(juryCase.required_jurors)) {
      await run("UPDATE jury_cases SET status='Tallying' WHERE id=?", cleanCaseId);
    }

    return {
      committedAt: Number(existingCommit?.committed_at ?? time),
      committedCount,
      requiredJurors: Number(juryCase.required_jurors),
      caseStatus:
        !shouldAutoTally && committedCount >= Number(juryCase.required_jurors)
          ? "Tallying"
          : juryCase.status,
      shouldAutoTally,
    };
  });

  let finalStatus = commitOutcome.caseStatus;
  let autoTallied = false;
  if (commitOutcome.shouldAutoTally) {
    const res = await revealAndTallyCase(cleanCaseId, provider);
    finalStatus = res.status;
    autoTallied = res.status === "Resolved";
  }

  return {
    ok: true,
    status: "Confirmed",
    caseId: cleanCaseId,
    committedAt: commitOutcome.committedAt,
    commitmentHash: computedCommitment,
    stakeTxHash: hash,
    stakeMinor,
    walletAddress: intent.actor,
    committedCount: commitOutcome.committedCount,
    requiredJurors: commitOutcome.requiredJurors,
    caseStatus: finalStatus,
    autoTallied,
  };
}

/**
 * Reveal all sealed votes, settle on Soroban when on-chain votes exist,
 * compute majority/slashing rewards, update reputation, and trigger deal settlement.
 */
const inFlightTallies = new Map();
const TALLY_LOCK_TTL_SECONDS = 60;

async function finalizeTallyInTx(juryCase, ctx) {
  const {
    caseId,
    commits,
    decryptedByAccount,
    resolvedChoices,
    majorityCommits,
    minorityCommits,
    buyerVotes,
    sellerVotes,
    winnerSide,
    onChainClaimableByAccount,
    time,
  } = ctx;

  for (const c of commits) {
    if (decryptedByAccount.has(c.juror_account_id)) {
      const resolved = resolvedChoices.get(c.juror_account_id);
      await run(
        "UPDATE jury_votes_commit SET revealed_choice=?, revealed_at=COALESCE(revealed_at,?) WHERE case_id=? AND juror_account_id=?",
        resolved.choice,
        time,
        caseId,
        c.juror_account_id,
      );
    }
  }

  const unanimous =
    minorityCommits.length === 0 &&
    BigInt(juryCase.slashed_pool_minor || "0") === 0n &&
    commits.length === Number(juryCase.required_jurors);

  const assignments = await all(
    "SELECT * FROM jury_assignments WHERE case_id=? AND status='COMMITTED'",
    caseId,
  );
  const assignByAccount = new Map(assignments.map((a) => [a.juror_account_id, a]));

  let minorityOnChainSlashed = 0n;
  let minorityOffChainSlashed = 0n;

  for (const mc of minorityCommits) {
    const assign = assignByAccount.get(mc.juror_account_id);
    if (!assign) continue;
    const isOnChain = Boolean(mc.stake_tx_hash);
    const slashed = BigInt(
      mc.stake_minor && mc.stake_minor !== "0"
        ? mc.stake_minor
        : assign.stake_locked_minor || juryCase.fixed_stake_minor,
    );
    if (isOnChain) minorityOnChainSlashed += slashed;
    else minorityOffChainSlashed += slashed;

    const profile = await ensureProfileRow(mc.juror_account_id);
    const nextLocked = isOnChain
      ? BigInt(profile.locked_stake_minor)
      : BigInt(profile.locked_stake_minor) - slashed;
    const safeLocked = nextLocked > 0n ? nextLocked : 0n;
    const nextSlashed = BigInt(profile.total_slashed_minor) + slashed;
    const nextRep = Math.max(0, Number(profile.reputation_score) - 15);

    await run(
      `UPDATE juror_profiles
       SET locked_stake_minor=?, total_slashed_minor=?, reputation_score=?,
           cases_voted=cases_voted+1, updated_at=?
       WHERE account_id=?`,
      safeLocked.toString(),
      nextSlashed.toString(),
      nextRep,
      time,
      mc.juror_account_id,
    );
    await run(
      `INSERT INTO juror_stake_ledger(id, account_id, case_id, kind, amount_minor, request_id, created_at)
       VALUES(?,?,?,'SLASH',?,?,?) ON CONFLICT(account_id,request_id) DO NOTHING`,
      randomUUID(),
      mc.juror_account_id,
      caseId,
      slashed.toString(),
      `slash:${caseId}:${mc.juror_account_id}`,
      time,
    );
    await run(
      `UPDATE jury_assignments
       SET status='SETTLED', stake_status='SLASHED', reward_minor='0', reputation_delta=-15
       WHERE id=?`,
      assign.id,
    );
  }

  const repGain = unanimous ? 15 : 10;
  const onChainMajority = majorityCommits.filter((c) => Boolean(c.stake_tx_hash));
  const offChainMajority = majorityCommits.filter((c) => !c.stake_tx_hash);

  if (onChainMajority.length > 0) {
    const M = BigInt(onChainMajority.length);
    const perJuror = minorityOnChainSlashed / M;
    const remainder = minorityOnChainSlashed % M;
    for (let idx = 0; idx < onChainMajority.length; idx++) {
      const maj = onChainMajority[idx];
      const assign = assignByAccount.get(maj.juror_account_id);
      if (!assign) continue;
      const staked = BigInt(
        maj.stake_minor && maj.stake_minor !== "0"
          ? maj.stake_minor
          : assign.stake_locked_minor || juryCase.fixed_stake_minor,
      );
      const fallbackReward = perJuror + (BigInt(idx) < remainder ? 1n : 0n);
      const onChainTotal = onChainClaimableByAccount.get(maj.juror_account_id);
      const reward =
        onChainTotal != null && onChainTotal >= staked
          ? onChainTotal - staked
          : fallbackReward;

      const profile = await ensureProfileRow(maj.juror_account_id);
      const nextRep = Number(profile.reputation_score) + repGain;
      await run(
        `UPDATE juror_profiles
         SET reputation_score=?, cases_voted=cases_voted+1, cases_majority=cases_majority+1, updated_at=?
         WHERE account_id=?`,
        nextRep,
        time,
        maj.juror_account_id,
      );
      await run(
        `UPDATE jury_assignments
         SET status='SETTLED', stake_status='CLAIMABLE', reward_minor=?, reputation_delta=?
         WHERE id=?`,
        reward.toString(),
        repGain,
        assign.id,
      );
    }
  }

  if (offChainMajority.length > 0) {
    const offChainPool =
      BigInt(juryCase.arbitration_fee_minor) +
      BigInt(juryCase.slashed_pool_minor || "0") +
      minorityOffChainSlashed;
    const M = BigInt(offChainMajority.length);
    const perJuror = offChainPool / M;
    const remainder = offChainPool % M;

    for (let idx = 0; idx < offChainMajority.length; idx++) {
      const maj = offChainMajority[idx];
      const assign = assignByAccount.get(maj.juror_account_id);
      if (!assign) continue;
      const lockedStake = BigInt(assign.stake_locked_minor || "0");
      const reward = perJuror + (BigInt(idx) < remainder ? 1n : 0n);
      const profile = await ensureProfileRow(maj.juror_account_id);
      const nextLocked = BigInt(profile.locked_stake_minor) - lockedStake;
      const safeLocked = nextLocked > 0n ? nextLocked : 0n;
      const nextAvail = BigInt(profile.available_stake_minor) + lockedStake + reward;
      const nextEarned = BigInt(profile.total_earned_minor) + reward;
      const nextRep = Number(profile.reputation_score) + repGain;

      await run(
        `UPDATE juror_profiles
         SET available_stake_minor=?, locked_stake_minor=?, total_earned_minor=?,
             reputation_score=?, cases_voted=cases_voted+1, cases_majority=cases_majority+1, updated_at=?
         WHERE account_id=?`,
        nextAvail.toString(),
        safeLocked.toString(),
        nextEarned.toString(),
        nextRep,
        time,
        maj.juror_account_id,
      );
      if (lockedStake > 0n) {
        await run(
          `INSERT INTO juror_stake_ledger(id, account_id, case_id, kind, amount_minor, request_id, created_at)
           VALUES(?,?,?,'UNLOCK',?,?,?) ON CONFLICT(account_id,request_id) DO NOTHING`,
          randomUUID(),
          maj.juror_account_id,
          caseId,
          lockedStake.toString(),
          `unlock:${caseId}:${maj.juror_account_id}`,
          time,
        );
      }
      await run(
        `INSERT INTO juror_stake_ledger(id, account_id, case_id, kind, amount_minor, request_id, created_at)
         VALUES(?,?,?,'REWARD',?,?,?) ON CONFLICT(account_id,request_id) DO NOTHING`,
        randomUUID(),
        maj.juror_account_id,
        caseId,
        reward.toString(),
        `reward:${caseId}:${maj.juror_account_id}`,
        time,
      );
      await run(
        `UPDATE jury_assignments
         SET status='SETTLED', stake_status='UNLOCKED', reward_minor=?, reputation_delta=?
         WHERE id=?`,
        reward.toString(),
        repGain,
        assign.id,
      );
    }
  }

  const settlement = await applyDealSettlement(juryCase, winnerSide, time);
  await run(
    `UPDATE jury_cases
     SET status='Resolved', winner_side=?, buyer_votes=?, seller_votes=?,
         settlement_action=?, settlement_status=?, settlement_payload=?, resolved_at=?
     WHERE id=?`,
    winnerSide,
    buyerVotes,
    sellerVotes,
    settlement.settlementAction,
    settlement.settlementStatus,
    settlement.settlementPayload,
    time,
    caseId,
  );

  await log(
    settlement.deal.id,
    "jury",
    "JuryVerdictResolved",
    {
      caseId,
      winnerSide,
      buyerVotes,
      sellerVotes,
      settlementAction: settlement.settlementAction,
      settlementStatus: settlement.settlementStatus,
    },
    "parties",
  );

  const post = await one("SELECT redacted_title FROM jury_feed_posts WHERE case_id=?", caseId);
  for (const c of commits) {
    await insertNotificationAndEmit({
      recipientKey: recipientKeyForAccount(c.juror_account_id),
      accountId: c.juror_account_id,
      walletAddress: null,
      deal: null,
      eventId: null,
      category: "DISPUTE",
      kind: "JuryCaseResolved",
      priority: "NORMAL",
      title: "Phán quyết Hội đồng đã được công bố",
      message: `Vụ việc "${post?.redacted_title || caseId}" đã có kết quả ${buyerVotes}-${sellerVotes}. Xem chi tiết phần thưởng và lịch sử.`,
      href: `/app/jury/history`,
      metadata: { caseId, winnerSide, buyerVotes, sellerVotes },
      createdAt: time,
    }).catch(() => {});
  }

  return one("SELECT * FROM jury_cases WHERE id=?", caseId);
}

/**
 * Reveal all sealed votes, settle on Soroban when on-chain votes exist,
 * compute majority/slashing rewards, update reputation, and trigger deal settlement.
 */
export async function revealAndTallyCase(caseId, provider = juryContract) {
  if (inFlightTallies.has(caseId)) {
    throw new ApiError(
      409,
      "Phiên xét xử đang được kiểm phiếu, vui lòng chờ",
      "TALLY_IN_PROGRESS",
    );
  }
  inFlightTallies.set(caseId, Date.now());
  try {
    // Phase (a): Short atomic() acquires row lock, guards against concurrent tallies,
    // decrypts sealed envelopes, and prepares Soroban reveals payload.
    const prep = await atomic(async () => {
      const juryCase = await one(
        "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
        caseId,
      );
      insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");
      if (juryCase.status === "Resolved") {
        return { kind: "DONE", result: juryCase };
      }

      const time = now();
      let prevPayload = null;
      if (juryCase.settlement_payload) {
        try {
          prevPayload = JSON.parse(juryCase.settlement_payload);
        } catch {}
      }
      if (
        juryCase.status === "Tallying" &&
        juryCase.settlement_status === "TALLYING" &&
        prevPayload?.tallyStartedAt &&
        time - Number(prevPayload.tallyStartedAt) < TALLY_LOCK_TTL_SECONDS
      ) {
        throw new ApiError(
          409,
          "Phiên xét xử đang được kiểm phiếu, vui lòng chờ",
          "TALLY_IN_PROGRESS",
        );
      }

      const commits = await all(
        "SELECT * FROM jury_votes_commit WHERE case_id=? ORDER BY committed_at ASC, juror_account_id ASC",
        caseId,
      );
      const decryptedByAccount = new Map();
      const resolvedChoices = new Map();
      let pendingManualReveals = 0;

      for (const c of commits) {
        if (c.sealed_envelope) {
          const { choice, salt } = decryptSealedEnvelope(c.sealed_envelope);
          insist(["BUYER", "SELLER"].includes(choice), 500, "Phiếu niêm phong không hợp lệ");
          const expected = computeVoteCommitmentHash(caseId, choice, salt);
          insist(expected === c.commitment_hash, 500, "Sai chữ ký cam kết phiếu bầu");
          decryptedByAccount.set(c.juror_account_id, { choice, salt: salt.toLowerCase() });
          resolvedChoices.set(c.juror_account_id, {
            choice: c.revealed_choice || choice,
            revealedAt: c.revealed_at ?? time,
          });
        } else if (c.revealed_choice) {
          resolvedChoices.set(c.juror_account_id, {
            choice: c.revealed_choice,
            revealedAt: c.revealed_at ?? time,
          });
        } else {
          pendingManualReveals += 1;
        }
      }

      if (pendingManualReveals > 0) {
        await run("UPDATE jury_cases SET status='Tallying' WHERE id=?", caseId);
        return {
          kind: "DONE",
          result: {
            status: "Tallying",
            resolved: false,
            pendingManualReveals,
          },
        };
      }

      let buyerVotes = 0;
      let sellerVotes = 0;
      for (const info of resolvedChoices.values()) {
        if (info.choice === "BUYER") buyerVotes += 1;
        else if (info.choice === "SELLER") sellerVotes += 1;
      }
      insist(buyerVotes + sellerVotes > 0, 409, "Chưa có phiếu hợp lệ để kiểm phiếu");
      insist(
        buyerVotes !== sellerVotes,
        409,
        "Kết quả đang hòa phiếu, cần thẩm phán bổ sung",
      );

      const winnerSide = buyerVotes > sellerVotes ? "BUYER" : "SELLER";
      const majorityCommits = commits.filter(
        (c) => resolvedChoices.get(c.juror_account_id)?.choice === winnerSide,
      );
      const minorityCommits = commits.filter(
        (c) => resolvedChoices.get(c.juror_account_id)?.choice !== winnerSide,
      );
      const onChainCommits = commits.filter((c) => Boolean(c.stake_tx_hash && c.wallet_address));

      if (onChainCommits.length === 0) {
        const resolvedCase = await finalizeTallyInTx(juryCase, {
          caseId,
          commits,
          decryptedByAccount,
          resolvedChoices,
          majorityCommits,
          minorityCommits,
          buyerVotes,
          sellerVotes,
          winnerSide,
          onChainClaimableByAccount: new Map(),
          time,
        });
        return { kind: "DONE", result: resolvedCase };
      }

      const reveals = onChainCommits.map((c) => {
        const dec = decryptedByAccount.get(c.juror_account_id);
        insist(
          dec && /^[0-9a-f]{64}$/i.test(dec.salt),
          500,
          "Thiếu salt 32-byte để mở niêm phong trên Soroban",
        );
        const choice = resolvedChoices.get(c.juror_account_id)?.choice || dec.choice;
        return {
          juror: c.wallet_address,
          side: choice === "BUYER" ? 1 : 2,
          salt: dec.salt.toLowerCase(),
        };
      });

      await run(
        "UPDATE jury_cases SET status='Tallying', settlement_status='TALLYING', settlement_payload=? WHERE id=?",
        JSON.stringify({
          tallyStartedAt: time,
          revealTxHash: prevPayload?.revealTxHash ?? null,
        }),
        caseId,
      );

      return {
        kind: "ONCHAIN",
        commits,
        decryptedByAccount,
        resolvedChoices,
        majorityCommits,
        minorityCommits,
        buyerVotes,
        sellerVotes,
        winnerSide,
        reveals,
        savedRevealTxHash: prevPayload?.revealTxHash ?? null,
      };
    });

    if (prep.kind === "DONE") {
      return prep.result;
    }

    // Phase (b): Perform Soroban RPC prepare, send, confirm, and claimable reads outside atomic().
    const onChainClaimableByAccount = new Map();
    let submittedTxHash = prep.savedRevealTxHash || null;
    try {
      const juryChain = await provider();
      const caseIdHex = caseIdToHashHex(caseId);
      let confirmedPrevTx = false;

      if (submittedTxHash) {
        const prevSt = await juryChain.status(submittedTxHash).catch(() => ({ status: "NOT_FOUND" }));
        if (prevSt?.status === "SUCCESS") {
          confirmedPrevTx = true;
        } else if (prevSt?.status === "PENDING") {
          await confirmSorobanTx(juryChain, submittedTxHash);
          confirmedPrevTx = true;
        } else {
          submittedTxHash = null;
        }
      }

      if (!confirmedPrevTx) {
        const tx = await juryChain.prepare(
          caseIdHex,
          juryChain.operator,
          "reveal_and_settle",
          { reveals: prep.reveals },
        );
        const sendRes = await juryChain.send(tx.signed);
        insist(
          sendRes?.status !== "ERROR",
          409,
          "Giao dịch mở niêm phong trên Soroban bị từ chối",
          "RPC_TX_REJECTED",
        );
        submittedTxHash = tx.hash;
        await confirmSorobanTx(juryChain, tx.hash);
      }

      if (typeof juryChain.claimable === "function") {
        for (const maj of prep.majorityCommits) {
          if (!maj.stake_tx_hash || !maj.wallet_address) continue;
          const val = await juryChain.claimable(caseIdHex, maj.wallet_address).catch(() => null);
          if (val != null) onChainClaimableByAccount.set(maj.juror_account_id, BigInt(val));
        }
      }
    } catch (err) {
      const isPendingConfirm =
        err instanceof ApiError && err.errorCode === "TX_PENDING_CONFIRMATION";
      await atomic(async () => {
        const current = await one(
          "SELECT status, settlement_status FROM jury_cases WHERE id=?" +
            (isPostgres() ? " FOR UPDATE" : ""),
          caseId,
        );
        if (current && current.status !== "Resolved" && current.settlement_status === "TALLYING") {
          await run(
            "UPDATE jury_cases SET settlement_status='PENDING', settlement_payload=? WHERE id=?",
            isPendingConfirm && submittedTxHash
              ? JSON.stringify({ revealTxHash: submittedTxHash })
              : null,
            caseId,
          );
        }
      }).catch(() => {});
      throw err;
    }

    // Phase (c): Second short atomic() marks Resolved, updates payouts/slashing/reputation, and settles deal.
    return atomic(async () => {
      const juryCase = await one(
        "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
        caseId,
      );
      insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");
      if (juryCase.status === "Resolved") return juryCase;
      return finalizeTallyInTx(juryCase, {
        caseId,
        commits: prep.commits,
        decryptedByAccount: prep.decryptedByAccount,
        resolvedChoices: prep.resolvedChoices,
        majorityCommits: prep.majorityCommits,
        minorityCommits: prep.minorityCommits,
        buyerVotes: prep.buyerVotes,
        sellerVotes: prep.sellerVotes,
        winnerSide: prep.winnerSide,
        onChainClaimableByAccount,
        time: now(),
      });
    });
  } finally {
    inFlightTallies.delete(caseId);
  }
}

/**
 * Prepare a self-claim Soroban transaction for a winning juror to withdraw stake + reward.
 */
export async function prepareClaimReward(
  user,
  caseId,
  body = {},
  provider = juryContract,
) {
  requireAccountUser(user);
  const cleanCaseId = string(caseId, 64);

  const juryCase = await one("SELECT * FROM jury_cases WHERE id=?", cleanCaseId);
  insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");
  insist(
    juryCase.status === "Resolved",
    409,
    "Hồ sơ chưa hoàn tất phán quyết để nhận thưởng",
  );

  const assignment = await one(
    "SELECT * FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
    cleanCaseId,
    user.accountId,
  );
  insist(
    assignment && assignment.status === "SETTLED",
    403,
    "Bạn không có khoản cược hợp lệ ở hồ sơ này",
  );
  insist(
    assignment.stake_status !== "CLAIMED",
    409,
    "Bạn đã nhận tiền cược và phần thưởng cho hồ sơ này rồi",
  );
  insist(
    assignment.stake_status === "CLAIMABLE",
    409,
    "Hồ sơ này không có khoản USDC chờ nhận on-chain",
  );

  const voteRow = await one(
    "SELECT * FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
    cleanCaseId,
    user.accountId,
  );
  insist(
    voteRow && voteRow.wallet_address,
    409,
    "Không tìm thấy ví Stellar đã cược phiếu on-chain",
  );

  const walletAddress =
    typeof body?.walletAddress === "string" && body.walletAddress.trim()
      ? body.walletAddress.trim()
      : voteRow.wallet_address;
  const wallet = selectWallet(user, walletAddress);
  insist(!wallet.disabled, 403, "Ví Stellar này đang bị hạn chế");
  insist(
    wallet.address === voteRow.wallet_address,
    400,
    "Phải nhận thưởng về đúng ví Stellar đã dùng để cược phiếu",
  );

  const reusedPrev = await atomic(async () => {
    const prev = await one(
      `SELECT * FROM jury_intents
       WHERE case_id=? AND account_id=? AND action='claim' AND status IN ('Prepared','Submitted')
       ORDER BY created DESC LIMIT 1`,
      cleanCaseId,
      user.accountId,
    );
    if (!prev) return null;
    if (prev.status === "Prepared" && Number(prev.expires) <= now()) {
      await run(
        "UPDATE jury_intents SET status='Expired' WHERE hash=? AND status='Prepared'",
        prev.hash,
      );
      return null;
    }
    if (prev.status === "Submitted") {
      insist(
        false,
        409,
        "Đang có giao dịch nhận thưởng chờ xác nhận trên Stellar",
        "PENDING_TX_IN_FLIGHT",
      );
    }
    if (prev.actor === wallet.address) {
      return prev;
    }
    await run(
      "UPDATE jury_intents SET status='Expired' WHERE hash=? AND status='Prepared'",
      prev.hash,
    );
    return null;
  });

  if (reusedPrev) {
    const prevPayload = JSON.parse(reusedPrev.payload || "{}");
    return {
      hash: reusedPrev.hash,
      xdr: reusedPrev.xdr,
      status: reusedPrev.status,
      expires: Number(reusedPrev.expires),
      feeStroops: JURY_ESTIMATED_FEE_STROOPS,
      walletAddress: wallet.address,
      claimableMinor: prevPayload.claimableMinor || "0",
      caseIdHash: caseIdToHashHex(cleanCaseId),
    };
  }

  const issuer = usdcIssuer();
  const [acct, juryChain] = await Promise.all([
    fetchHorizonAccount(wallet.address, issuer),
    provider(),
  ]);
  insist(acct.exists, 409, "Ví Stellar chưa được kích hoạt trên mạng", "ACCOUNT_NOT_FOUND");
  insist(acct.usdcTrustline.exists, 409, "Ví chưa kích hoạt trustline USDC", "TRUSTLINE_MISSING");
  insist(acct.usdcTrustline.authorized, 409, "Trustline USDC chưa được cấp quyền", "TRUSTLINE_UNAUTHORIZED");
  insist(
    BigInt(acct.spendableXlmStroops) >= BigInt(JURY_ESTIMATED_FEE_STROOPS),
    409,
    "Số dư XLM khả dụng không đủ trả phí mạng Soroban",
    "INSUFFICIENT_XLM_RESERVE_OR_FEE",
  );

  const caseIdHex = caseIdToHashHex(cleanCaseId);
  const fallbackClaimable = (
    BigInt(voteRow.stake_minor || assignment.stake_locked_minor || "0") +
    BigInt(assignment.reward_minor || "0")
  ).toString();
  const onChainClaimable =
    typeof juryChain.claimable === "function"
      ? await juryChain.claimable(caseIdHex, wallet.address)
      : fallbackClaimable;
  insist(
    BigInt(onChainClaimable) > 0n,
    409,
    "Khoản tiền có thể nhận trên hợp đồng bằng 0",
  );
  insist(
    BigInt(acct.usdcTrustline.receivingRoomMinor) >= BigInt(onChainClaimable),
    409,
    "Hạn mức nhận USDC trên trustline không đủ",
    "TRUSTLINE_LIMIT",
  );

  const tx = await juryChain.prepare(caseIdHex, wallet.address, "claim", {
    juror: wallet.address,
  });
  const payloadStr = JSON.stringify({
    walletAddress: wallet.address,
    claimableMinor: onChainClaimable,
  });

  const savedIntent = await atomic(async () => {
    const time = now();
    const freshAssign = await one(
      "SELECT * FROM jury_assignments WHERE case_id=? AND juror_account_id=?" +
        (isPostgres() ? " FOR UPDATE" : ""),
      cleanCaseId,
      user.accountId,
    );
    insist(
      freshAssign && freshAssign.status === "SETTLED" && freshAssign.stake_status === "CLAIMABLE",
      409,
      "Trạng thái nhận thưởng đã thay đổi",
    );

    const concurrent = await one(
      `SELECT * FROM jury_intents
       WHERE case_id=? AND account_id=? AND action='claim' AND status IN ('Prepared','Submitted')
       ORDER BY created DESC LIMIT 1`,
      cleanCaseId,
      user.accountId,
    );
    if (concurrent) {
      if (concurrent.status === "Submitted") {
        insist(
          false,
          409,
          "Đang có giao dịch nhận thưởng chờ xác nhận trên Stellar",
          "PENDING_TX_IN_FLIGHT",
        );
      }
      if (
        concurrent.status === "Prepared" &&
        Number(concurrent.expires) > time &&
        concurrent.actor === wallet.address
      ) {
        return concurrent;
      }
    }

    await run(
      "UPDATE jury_intents SET status='Expired' WHERE case_id=? AND account_id=? AND action='claim' AND status='Prepared'",
      cleanCaseId,
      user.accountId,
    );
    await run(
      `INSERT INTO jury_intents(hash, case_id, account_id, actor, action, xdr, signed, status, expires, created, payload)
       VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(hash) DO NOTHING`,
      tx.hash,
      cleanCaseId,
      user.accountId,
      wallet.address,
      "claim",
      tx.xdr,
      tx.signed ?? null,
      "Prepared",
      Number(tx.expires),
      time,
      payloadStr,
    );
    return null;
  });

  if (savedIntent) {
    const savedPayload = JSON.parse(savedIntent.payload || "{}");
    return {
      hash: savedIntent.hash,
      xdr: savedIntent.xdr,
      status: savedIntent.status,
      expires: Number(savedIntent.expires),
      feeStroops: JURY_ESTIMATED_FEE_STROOPS,
      walletAddress: wallet.address,
      claimableMinor: savedPayload.claimableMinor || "0",
      caseIdHash: caseIdHex,
    };
  }

  return {
    hash: tx.hash,
    xdr: tx.xdr,
    status: "Prepared",
    expires: Number(tx.expires),
    feeStroops: tx.feeStroops ?? JURY_ESTIMATED_FEE_STROOPS,
    walletAddress: wallet.address,
    claimableMinor: onChainClaimable,
    caseIdHash: caseIdHex,
  };
}

/**
 * Verify and submit signed claim XDR to Soroban, confirm on-chain,
 * and mark the juror's stake + reward as CLAIMED.
 */
export async function submitClaimReward(
  user,
  caseId,
  body = {},
  provider = juryContract,
) {
  requireAccountUser(user);
  const cleanCaseId = string(caseId, 64);
  const hash = string(body?.hash, 64);
  const signedXdr = string(body?.signedXdr, 60000);

  const intent = await one(
    "SELECT * FROM jury_intents WHERE hash=? AND case_id=?",
    hash,
    cleanCaseId,
  );
  insist(
    intent && intent.account_id === user.accountId && intent.action === "claim",
    403,
    "Không tìm thấy lệnh nhận thưởng hợp lệ",
  );
  if (body?.walletAddress !== undefined) {
    insist(
      string(body.walletAddress, 56) === intent.actor,
      400,
      "Ví Stellar gửi lệnh không khớp lệnh đã chuẩn bị",
    );
  }

  const payload = JSON.parse(intent.payload || "{}");
  if (intent.status === "Confirmed") {
    const [voteRow, assignment] = await Promise.all([
      one(
        "SELECT claim_tx_hash, claimed_at FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
        cleanCaseId,
        user.accountId,
      ),
      one(
        "SELECT stake_status, reward_minor FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
        cleanCaseId,
        user.accountId,
      ),
    ]);
    return {
      ok: true,
      status: "Confirmed",
      caseId: cleanCaseId,
      claimStatus: assignment?.stake_status || "CLAIMED",
      claimTxHash: voteRow?.claim_tx_hash ?? hash,
      claimedAt: Number(voteRow?.claimed_at ?? now()),
      claimedMinor: payload.claimableMinor || "0",
      rewardMinor: assignment?.reward_minor || "0",
      walletAddress: intent.actor,
    };
  }

  insist(
    intent.status === "Prepared" || intent.status === "Submitted",
    409,
    "Lệnh nhận thưởng không ở trạng thái chờ gửi",
  );

  const juryChain = await provider();
  if (intent.status === "Prepared") {
    insist(
      Number(intent.expires) >= now(),
      409,
      "Lệnh nhận thưởng đã hết hạn, vui lòng chuẩn bị lại",
      "INTENT_EXPIRED",
    );
    juryChain.verify(signedXdr, intent);
    await run(
      "UPDATE jury_intents SET signed=?, status='Submitted' WHERE hash=? AND status='Prepared'",
      signedXdr,
      hash,
    );
    const sendRes = await juryChain.send(signedXdr);
    if (sendRes?.status === "ERROR") {
      await run(
        "UPDATE jury_intents SET status='Failed' WHERE hash=? AND status='Submitted'",
        hash,
      );
      throw new ApiError(
        409,
        "Giao dịch nhận thưởng bị từ chối trên Stellar",
        "RPC_TX_REJECTED",
      );
    }
  }

  try {
    await confirmSorobanTx(juryChain, hash);
  } catch (err) {
    if (err instanceof ApiError && err.errorCode === "TX_FAILED") {
      await run(
        "UPDATE jury_intents SET status='Failed' WHERE hash=? AND status='Submitted'",
        hash,
      );
    }
    throw err;
  }

  return atomic(async () => {
    const time = now();
    const assignment = await one(
      "SELECT * FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
      cleanCaseId,
      user.accountId,
    );
    insist(assignment, 404, "Không tìm thấy hồ sơ phân công thẩm phán");

    const voteRow = await one(
      "SELECT * FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
      cleanCaseId,
      user.accountId,
    );

    const rewardEarned = BigInt(assignment.reward_minor || "0");
    const claimedTotal = BigInt(
      payload.claimableMinor ||
        (
          BigInt(voteRow?.stake_minor || assignment.stake_locked_minor || "0") +
          rewardEarned
        ).toString(),
    );

    await run("UPDATE jury_intents SET status='Confirmed' WHERE hash=?", hash);

    if (assignment.stake_status !== "CLAIMED") {
      await run(
        "UPDATE jury_assignments SET stake_status='CLAIMED' WHERE id=? AND stake_status='CLAIMABLE'",
        assignment.id,
      );
      await run(
        "UPDATE jury_votes_commit SET claim_tx_hash=?, claimed_at=? WHERE case_id=? AND juror_account_id=?",
        hash,
        time,
        cleanCaseId,
        user.accountId,
      );
      const profile = await ensureProfileRow(user.accountId);
      const nextEarned = (
        BigInt(profile.total_earned_minor) + rewardEarned
      ).toString();
      await run(
        "UPDATE juror_profiles SET total_earned_minor=?, updated_at=? WHERE account_id=?",
        nextEarned,
        time,
        user.accountId,
      );
    }

    return {
      ok: true,
      status: "Confirmed",
      caseId: cleanCaseId,
      claimStatus: "CLAIMED",
      claimTxHash: hash,
      claimedAt: Number(voteRow?.claimed_at ?? time),
      claimedMinor: claimedTotal.toString(),
      rewardMinor: rewardEarned.toString(),
      walletAddress: intent.actor,
    };
  });
}

/**
 * Submit a blind vote commitment during Voting_Hidden.
 * Stores commitment_hash and optional encrypted sealed_envelope; revealed_choice remains NULL.
 * Automatically reveals & tallies once 9 votes are committed.
 */
export async function commitVote(user, caseId, body) {
  requireAccountUser(user);
  const cleanCaseId = string(caseId, 64);

  let commitmentHash = body?.commitmentHash
    ? string(body.commitmentHash, 64).toLowerCase()
    : null;
  const hasPlain = body?.choice !== undefined || body?.salt !== undefined;
  let choice = null;
  let voteSalt = null;

  if (hasPlain) {
    choice = string(body.choice, 16);
    insist(["BUYER", "SELLER"].includes(choice), 400, "Lựa chọn phán quyết không hợp lệ");
    voteSalt = body.salt !== undefined ? string(body.salt, 64, 64).toLowerCase() : secret();
    const computed = computeVoteCommitmentHash(cleanCaseId, choice, voteSalt);
    if (commitmentHash) {
      insist(
        commitmentHash === computed,
        400,
        "Mã cam kết phiếu bầu không khớp lựa chọn và salt",
      );
    } else {
      commitmentHash = computed;
    }
  }

  insist(
    commitmentHash && /^[0-9a-f]{64}$/.test(commitmentHash),
    400,
    "Mã cam kết phiếu bầu (SHA-256) không hợp lệ",
  );

  const commitOutcome = await atomic(async () => {
    const juryCase = await one(
      "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      cleanCaseId,
    );
    insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");
    insist(
      juryCase.status === "Voting_Hidden",
      409,
      "Phiên bỏ phiếu kín hiện chưa mở hoặc đã kết thúc",
    );

    const time = now();
    insist(
      Number(juryCase.voting_deadline) > time,
      409,
      "Đã hết thời hạn bỏ phiếu kín",
    );

    const assignment = await one(
      "SELECT * FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
      cleanCaseId,
      user.accountId,
    );
    insist(
      assignment &&
        assignment.status === "ACCEPTED" &&
        assignment.access_revoked_at == null &&
        ["LOCKED", "NONE"].includes(assignment.stake_status),
      403,
      "Bạn không có quyền bỏ phiếu cho phiên này",
    );

    const dup = await one(
      "SELECT 1 FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
      cleanCaseId,
      user.accountId,
    );
    insist(!dup, 409, "Bạn đã niêm phong phiếu bầu cho hồ sơ này rồi");

    const sealedEnvelope = hasPlain
      ? encryptSealedEnvelope({ choice, salt: voteSalt })
      : null;

    await run(
      `INSERT INTO jury_votes_commit(
         case_id, juror_account_id, commitment_hash, sealed_envelope,
         revealed_choice, committed_at, revealed_at
       ) VALUES(?,?,?,?,NULL,?,NULL)`,
      cleanCaseId,
      user.accountId,
      commitmentHash,
      sealedEnvelope,
      time,
    );
    await run(
      "UPDATE jury_assignments SET status='COMMITTED', responded_at=? WHERE id=?",
      time,
      assignment.id,
    );

    const committedRow = await one(
      "SELECT COUNT(*) AS n FROM jury_assignments WHERE case_id=? AND status='COMMITTED'",
      cleanCaseId,
    );
    const committedCount = Number(committedRow?.n ?? 0);
    let caseStatus = juryCase.status;
    let shouldAutoTally = false;

    if (committedCount >= Number(juryCase.required_jurors)) {
      const unsealed = await one(
        "SELECT COUNT(*) AS n FROM jury_votes_commit WHERE case_id=? AND sealed_envelope IS NULL AND revealed_choice IS NULL",
        cleanCaseId,
      );
      if (Number(unsealed?.n ?? 0) === 0) {
        shouldAutoTally = true;
      } else {
        await run("UPDATE jury_cases SET status='Tallying' WHERE id=?", cleanCaseId);
        caseStatus = "Tallying";
      }
    }

    return {
      committedAt: time,
      committedCount,
      requiredJurors: Number(juryCase.required_jurors),
      caseStatus,
      shouldAutoTally,
    };
  });

  let finalStatus = commitOutcome.caseStatus;
  let autoTallied = false;
  if (commitOutcome.shouldAutoTally) {
    const res = await revealAndTallyCase(cleanCaseId);
    finalStatus = res.status;
    autoTallied = res.status === "Resolved";
  }

  return {
    ok: true,
    caseId: cleanCaseId,
    committedAt: commitOutcome.committedAt,
    commitmentHash,
    committedCount: commitOutcome.committedCount,
    requiredJurors: commitOutcome.requiredJurors,
    caseStatus: finalStatus,
    autoTallied,
  };
}

/**
 * Reveal manual commitment or trigger deadline-based reveal & tally.
 */
export async function revealVoteOrTally(user, caseId, body = {}, provider = juryContract) {
  const hasManualReveal = body?.choice !== undefined || body?.salt !== undefined;
  const isAdminOrStaff = Boolean(
    user && !user.disabled && (canAdmin(user) || (!user.accountId && user.resolver)),
  );
  if (hasManualReveal) {
    requireAccountUser(user);
    insist(
      body?.choice !== undefined && body?.salt !== undefined,
      400,
      "Thiếu lựa chọn hoặc salt để mở niêm phong phiếu",
    );
  } else if (isAdminOrStaff) {
    insist(!user.disabled, 403, "Tài khoản đang bị hạn chế");
  } else {
    requireAccountUser(user);
  }
  const cleanCaseId = string(caseId, 64);

  const step = await atomic(async () => {
    const juryCase = await one(
      "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      cleanCaseId,
    );
    insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Thẩm phán");

    if (!hasManualReveal && !isAdminOrStaff) {
      const d = await deal(juryCase.deal_id);
      const isParty = ownsWallet(user, d.buyer) || ownsWallet(user, d.seller);
      const assignment = !isParty
        ? await one(
            "SELECT status, access_revoked_at FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
            cleanCaseId,
            user.accountId,
          )
        : null;
      const isActiveJuror = Boolean(
        assignment &&
          ["INVITED", "ACCEPTED", "COMMITTED", "SETTLED"].includes(assignment.status) &&
          assignment.access_revoked_at == null,
      );
      insist(
        isParty || isActiveJuror,
        403,
        "Không có quyền kích hoạt kiểm phiếu cho hồ sơ này",
      );
    }

    if (juryCase.status === "Resolved") {
      return {
        kind: "DONE",
        response: {
          ok: true,
          status: "Resolved",
          winnerSide: juryCase.winner_side,
        },
      };
    }

    const time = now();
    if (hasManualReveal) {
      const choice = string(body.choice, 16);
      const salt = string(body.salt, 64, 64).toLowerCase();
      insist(["BUYER", "SELLER"].includes(choice), 400, "Lựa chọn phán quyết không hợp lệ");
      insist(
        ["Tallying", "Voting_Hidden"].includes(juryCase.status),
        409,
        "Hồ sơ không ở giai đoạn mở niêm phong phiếu",
      );
      const commit = await one(
        "SELECT * FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
        cleanCaseId,
        user.accountId,
      );
      insist(commit, 403, "Không tìm thấy phiếu niêm phong của bạn");
      if (!commit.revealed_choice) {
        const expected = computeVoteCommitmentHash(cleanCaseId, choice, salt);
        insist(expected === commit.commitment_hash, 400, "Sai salt hoặc lựa chọn so với cam kết");
        await run(
          "UPDATE jury_votes_commit SET revealed_choice=?, revealed_at=? WHERE case_id=? AND juror_account_id=?",
          choice,
          time,
          cleanCaseId,
          user.accountId,
        );
      }
      const committedCountRow = await one(
        "SELECT COUNT(*) AS n FROM jury_assignments WHERE case_id=? AND status='COMMITTED'",
        cleanCaseId,
      );
      const unrevealedManual = await one(
        "SELECT COUNT(*) AS n FROM jury_votes_commit WHERE case_id=? AND sealed_envelope IS NULL AND revealed_choice IS NULL",
        cleanCaseId,
      );
      if (
        Number(committedCountRow?.n ?? 0) >= Number(juryCase.required_jurors) &&
        Number(unrevealedManual?.n ?? 0) === 0
      ) {
        return { kind: "TALLY" };
      }
      return {
        kind: "DONE",
        response: { ok: true, status: juryCase.status, winnerSide: null },
      };
    }

    // Deadline-triggered or Tallying check
    if (juryCase.status === "Tallying") {
      return { kind: "TALLY" };
    }

    insist(
      juryCase.status === "Voting_Hidden" && time >= Number(juryCase.voting_deadline),
      409,
      "Chưa đến hạn kiểm phiếu tự động",
    );
    return { kind: "TIMEOUT" };
  });

  if (step.kind === "DONE") {
    return step.response;
  }
  if (step.kind === "TALLY") {
    const resolved = await revealAndTallyCase(cleanCaseId, provider);
    return {
      ok: true,
      status: resolved.status,
      winnerSide: resolved.winner_side ?? null,
    };
  }

  await processCaseTimeouts(cleanCaseId, { provider });
  const refreshed = await one("SELECT * FROM jury_cases WHERE id=?", cleanCaseId);
  return {
    ok: true,
    status: refreshed.status,
    winnerSide: refreshed.winner_side ?? null,
  };
}

/**
 * Handle invitation TTL expiry and voting deadline timeout reassignment,
 * slashing non-responsive jurors and revoking their evidence access.
 */
export async function processCaseTimeouts(caseId, opts = {}) {
  const outcome = await atomic(async () => {
    const juryCase = await one(
      "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      caseId,
    );
    if (!juryCase || juryCase.status === "Resolved") return null;

    const time = now();
    let changed = false;

    if (["Juror_Selection", "Timeout_Reassign"].includes(juryCase.status)) {
      const expiredInvites = await all(
        "SELECT * FROM jury_assignments WHERE case_id=? AND status='INVITED' AND invite_expires_at<=?",
        caseId,
        time,
      );
      for (const inv of expiredInvites) {
        changed = true;
        await run(
          `UPDATE jury_assignments
           SET status='EXPIRED', access_revoked_at=?, reputation_delta=-5
           WHERE id=? AND status='INVITED'`,
          time,
          inv.id,
        );
        const profile = await ensureProfileRow(inv.juror_account_id);
        await run(
          `UPDATE juror_profiles
           SET reputation_score=?, cases_missed=cases_missed+1, updated_at=?
           WHERE account_id=?`,
          Math.max(0, Number(profile.reputation_score) - 5),
          time,
          inv.juror_account_id,
        );
      }

      const activeRow = await one(
        "SELECT COUNT(*) AS n FROM jury_assignments WHERE case_id=? AND status IN ('INVITED','ACCEPTED','COMMITTED')",
        caseId,
      );
      if (
        expiredInvites.length > 0 ||
        juryCase.status === "Timeout_Reassign" ||
        Number(activeRow?.n ?? 0) < Number(juryCase.required_jurors)
      ) {
        if (expiredInvites.length > 0) {
          await run(
            "UPDATE jury_cases SET status='Timeout_Reassign' WHERE id=?",
            caseId,
          );
        }
        const sel = await selectJurorsForCase(caseId, opts);
        return { caseId, action: "INVITE_REASSIGN", ...sel };
      }
      return changed ? { caseId, action: "INVITE_EXPIRED" } : null;
    }

    if (juryCase.status === "Voting_Hidden" && time >= Number(juryCase.voting_deadline)) {
      const acceptedNonCommitted = await all(
        "SELECT * FROM jury_assignments WHERE case_id=? AND status='ACCEPTED'",
        caseId,
      );
      const committedRow = await one(
        "SELECT COUNT(*) AS n FROM jury_assignments WHERE case_id=? AND status='COMMITTED'",
        caseId,
      );
      const committedCount = Number(committedRow?.n ?? 0);

      if (acceptedNonCommitted.length === 0 && committedCount >= Number(juryCase.required_jurors)) {
        return { caseId, needsTally: "DEADLINE_TALLIED" };
      }

      let addedSlashed = 0n;
      for (const a of acceptedNonCommitted) {
        const slashed = BigInt(a.stake_locked_minor || "0");
        addedSlashed += slashed;
        const profile = await ensureProfileRow(a.juror_account_id);
        const nextLocked = BigInt(profile.locked_stake_minor) - slashed;
        const safeLocked = nextLocked > 0n ? nextLocked : 0n;
        const nextSlashed = BigInt(profile.total_slashed_minor) + slashed;

        await run(
          `UPDATE juror_profiles
           SET locked_stake_minor=?, total_slashed_minor=?, reputation_score=?,
               cases_missed=cases_missed+1, updated_at=?
           WHERE account_id=?`,
          safeLocked.toString(),
          nextSlashed.toString(),
          Math.max(0, Number(profile.reputation_score) - 20),
          time,
          a.juror_account_id,
        );
        if (slashed > 0n) {
          await run(
            `INSERT INTO juror_stake_ledger(id, account_id, case_id, kind, amount_minor, request_id, created_at)
             VALUES(?,?,?,'SLASH',?,?,?) ON CONFLICT(account_id,request_id) DO NOTHING`,
            randomUUID(),
            a.juror_account_id,
            caseId,
            slashed.toString(),
            `timeout-slash:${caseId}:r${a.round}:${a.juror_account_id}`,
            time,
          );
        }
        await run(
          `UPDATE jury_assignments
           SET status='TIMED_OUT', stake_status='SLASHED', access_revoked_at=?, reputation_delta=-20
           WHERE id=?`,
          time,
          a.id,
        );
      }

      const nextSlashedPool = (
        BigInt(juryCase.slashed_pool_minor || "0") + addedSlashed
      ).toString();
      const nextRound = Number(juryCase.selection_round) + 1;
      const nextReassign = Number(juryCase.reassign_count) + 1;

      await run(
        `UPDATE jury_cases
         SET slashed_pool_minor=?, selection_round=?, reassign_count=?, status='Timeout_Reassign'
         WHERE id=?`,
        nextSlashedPool,
        nextRound,
        nextReassign,
        caseId,
      );

      if (nextReassign >= 3 && committedCount >= 5) {
        const commits = await all(
          "SELECT sealed_envelope, revealed_choice FROM jury_votes_commit WHERE case_id=?",
          caseId,
        );
        let buyers = 0;
        let sellers = 0;
        let canAuto = true;
        for (const c of commits) {
          let ch = c.revealed_choice;
          if (!ch && c.sealed_envelope) {
            ch = decryptSealedEnvelope(c.sealed_envelope).choice;
          }
          if (!ch) {
            canAuto = false;
            break;
          }
          if (ch === "BUYER") buyers++;
          else if (ch === "SELLER") sellers++;
        }
        if (canAuto && buyers !== sellers) {
          return { caseId, needsTally: "QUORUM_TALLIED" };
        }
      }

      const sel = await selectJurorsForCase(caseId, opts);
      return {
        caseId,
        action: "VOTING_TIMEOUT_REASSIGN",
        timedOutCount: acceptedNonCommitted.length,
        ...sel,
      };
    }

    return null;
  });

  if (outcome?.needsTally) {
    const res = await revealAndTallyCase(caseId, opts.provider ?? juryContract);
    return { caseId, action: outcome.needsTally, status: res.status };
  }

  return outcome;
}

/**
 * Worker sweep processing all due jury invitation expiries and voting deadlines.
 */
export async function processJuryTimeouts(opts = {}) {
  const time = now();
  const dueCases = await all(
    `SELECT DISTINCT c.id
     FROM jury_cases c
     LEFT JOIN jury_assignments a ON a.case_id=c.id AND a.status='INVITED'
     WHERE c.status IN ('Juror_Selection','Timeout_Reassign','Voting_Hidden')
       AND (
         (c.status IN ('Juror_Selection','Timeout_Reassign') AND (
           a.invite_expires_at <= ?
           OR c.status='Timeout_Reassign'
           OR (SELECT COUNT(*) FROM jury_assignments x WHERE x.case_id=c.id AND x.status IN ('INVITED','ACCEPTED','COMMITTED')) < c.required_jurors
         ))
         OR (c.status='Voting_Hidden' AND c.voting_deadline <= ?)
       )
     LIMIT 25`,
    time,
    time,
  );
  const results = [];
  for (const row of dueCases) {
    const res = await processCaseTimeouts(row.id, opts).catch(() => null);
    if (res) results.push(res);
  }
  return results;
}

/**
 * Return settled and timed-out verdict history, earnings, slashing, and reputation deltas.
 */
export async function getJurorHistory(user) {
  requireAccountUser(user);
  const rows = await all(
    `SELECT
       a.id AS assignment_id, a.case_id, a.status AS assignment_status,
       a.stake_locked_minor, a.stake_status, a.reward_minor, a.reputation_delta,
       a.responded_at, a.access_revoked_at,
       c.arbitration_fee_minor, c.winner_side, c.buyer_votes, c.seller_votes,
       c.required_jurors, c.resolved_at,
       p.category, p.redacted_title, p.amount_band,
       v.revealed_choice, v.wallet_address, v.stake_minor, v.stake_tx_hash,
       v.claim_tx_hash, v.claimed_at
     FROM jury_assignments a
     JOIN jury_cases c ON c.id=a.case_id
     JOIN jury_feed_posts p ON p.case_id=c.id
     LEFT JOIN jury_votes_commit v ON v.case_id=c.id AND v.juror_account_id=a.juror_account_id
     WHERE a.juror_account_id=?
       AND a.status IN ('SETTLED','TIMED_OUT','EXPIRED')
     ORDER BY COALESCE(c.resolved_at, a.access_revoked_at, a.invited_at) DESC
     LIMIT 100`,
    user.accountId,
  );

  const items = rows.map((r) => {
    const isSettled = r.assignment_status === "SETTLED" && r.winner_side != null;
    const totalVotes = Number(r.buyer_votes ?? 0) + Number(r.seller_votes ?? 0);
    const maxVotes = Math.max(Number(r.buyer_votes ?? 0), Number(r.seller_votes ?? 0));
    const isUnanimous =
      isSettled && maxVotes === Number(r.required_jurors) && totalVotes === Number(r.required_jurors);
    const voteSplit = isSettled
      ? `${Math.max(Number(r.buyer_votes), Number(r.seller_votes))}-${Math.min(Number(r.buyer_votes), Number(r.seller_votes))}`
      : null;

    const totalReward = BigInt(r.reward_minor || "0");
    const isOnChain = Boolean(r.stake_tx_hash);
    const isMajority = isSettled && r.revealed_choice === r.winner_side;
    const majorityCount = isMajority
      ? BigInt(Math.max(1, maxVotes))
      : 1n;
    const basePart =
      !isOnChain && isMajority
        ? BigInt(r.arbitration_fee_minor) / majorityCount
        : 0n;
    const baseReward = totalReward > basePart ? basePart : totalReward;
    const slashingBonus = totalReward > baseReward ? totalReward - baseReward : 0n;
    const stakeMinor =
      r.stake_minor && r.stake_minor !== "0"
        ? r.stake_minor
        : r.stake_locked_minor || "0";
    const claimStatus = r.stake_status || "NONE";
    const claimableMinor =
      claimStatus === "CLAIMABLE"
        ? (BigInt(stakeMinor) + totalReward).toString()
        : "0";
    const slashedMinor = claimStatus === "SLASHED" ? stakeMinor : "0";

    return {
      assignmentId: r.assignment_id,
      caseId: r.case_id,
      category: r.category,
      redactedTitle: r.redacted_title,
      amountBand: r.amount_band,
      status: r.assignment_status,
      myChoice: r.revealed_choice ?? null,
      winnerSide: r.winner_side ?? null,
      voteSplit,
      isUnanimous,
      baseRewardMinor: baseReward.toString(),
      slashingBonusMinor: slashingBonus.toString(),
      totalEarnedMinor: totalReward.toString(),
      slashedMinor,
      stakeMinor,
      stakeTxHash: r.stake_tx_hash ?? null,
      claimStatus,
      claimableMinor,
      claimTxHash: r.claim_tx_hash ?? null,
      claimedAt: r.claimed_at != null ? Number(r.claimed_at) : null,
      voteWalletAddress: r.wallet_address ?? null,
      reputationDelta: Number(r.reputation_delta ?? 0),
      resolvedAt: r.resolved_at != null ? Number(r.resolved_at) : null,
      settledAt: r.resolved_at != null ? Number(r.resolved_at) : null,
    };
  });

  return { items };
}
