import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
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

export const DEFAULT_FIXED_STAKE_MINOR = "0"; // Zero stake required
export const DEFAULT_ARBITRATION_FEE_MINOR = "0";
export const DEFAULT_VOTE_TTL_SECONDS = 259200; // Default 3 days (72h)
export const JURY_ESTIMATED_FEE_STROOPS = "1000000";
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
  return "0";
}

function configArbitrationFeeMinor() {
  return "0";
}

function configVoteTtl(override) {
  if (Number.isSafeInteger(override) && override > 0) return override;
  const val = Number(process.env.VPAY_JURY_VOTE_TTL || DEFAULT_VOTE_TTL_SECONDS);
  return Number.isFinite(val) && val > 0 ? Math.floor(val) : DEFAULT_VOTE_TTL_SECONDS;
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
    "Vui lòng đăng nhập bằng tài khoản email để tham gia Hội đồng Trọng tài",
  );
  insist(!user.disabled, 403, "Tài khoản đang bị hạn chế");
}

/**
 * Checks whether the authenticated user is the buyer, seller, or case initiator of the deal.
 */
async function isDealParty(user, d, juryCase = null) {
  if (!user) return false;
  if (ownsWallet(user, d.buyer) || ownsWallet(user, d.seller)) return true;
  if (
    juryCase?.initiator_account_id &&
    user.accountId &&
    juryCase.initiator_account_id === user.accountId
  ) {
    return true;
  }
  if (user.accountId) {
    const partyAddrs = [d.buyer, d.seller].filter(Boolean);
    if (partyAddrs.length > 0) {
      const ph = partyAddrs.map(() => "?").join(",");
      const match = await one(
        `SELECT 1 FROM account_wallets WHERE account_id=? AND address IN (${ph})`,
        user.accountId,
        ...partyAddrs,
      );
      if (match) return true;
    }
  }
  return false;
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
  return {
    accountId,
    jurorAccountId: accountId,
    eligible: eligibility.eligible,
    eligibilityReasons: eligibility.eligibilityReasons,
    kycStatus: eligibility.kycStatus,
    completedDealsCount: eligibility.completedDealsCount,
    tradingRestricted: eligibility.tradingRestricted,
    isReady: Boolean(profile.is_ready),
    availableStakeMinor: "0",
    lockedStakeMinor: "0",
    totalEarnedMinor: "0",
    totalSlashedMinor: "0",
    reputationScore: Number(profile.reputation_score),
    casesVoted: Number(profile.cases_voted),
    casesMajority: Number(profile.cases_majority),
    casesMissed: Number(profile.cases_missed),
    fixedStakeMinor: "0",
    extraFeePoolMinor: "0",
    estimatedBaseRewardMinor: "0",
  };
}

/**
 * Return arbitrator profile and linked-wallet/restriction status (no stake required).
 */
export async function getJurorProfile(user) {
  requireAccountUser(user);
  const profile = await atomic(() => ensureProfileRow(user.accountId));
  const eligibility = await evaluateEligibility(user);
  return formatProfile(user.accountId, profile, eligibility);
}

/**
 * Toggle ready state (kept for API compatibility; open voting does not require opting in).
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
        eligibility.eligibilityReasons[0] || "Tài khoản đang bị hạn chế",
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

export async function depositStake(user, _body) {
  requireAccountUser(user);
  throw new ApiError(
    410,
    "Cơ chế trọng tài hiện tại không yêu cầu cược tiền (0 USDC).",
    "STAKE_NOT_REQUIRED",
  );
}

export async function withdrawStake(user, _body) {
  requireAccountUser(user);
  throw new ApiError(
    410,
    "Cơ chế trọng tài hiện tại không sử dụng ký quỹ cược tiền.",
    "STAKE_NOT_REQUIRED",
  );
}

/**
 * Kept for backwards compatibility; open unlimited arbitration requires no juror draw.
 */
export async function selectJurorsForCase(caseId) {
  const juryCase = await one("SELECT status FROM jury_cases WHERE id=?", caseId);
  return { selectedCount: 0, status: juryCase?.status ?? "Voting_Hidden" };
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

/**
 * Format case status. Vote counts are strictly hidden until status === 'Resolved'.
 */
function formatCaseStatus(juryCase, post) {
  const resolved = juryCase.status === "Resolved";
  const totalVotes = resolved
    ? Number(juryCase.buyer_votes ?? 0) + Number(juryCase.seller_votes ?? 0)
    : null;
  return {
    caseId: juryCase.id,
    dealId: juryCase.deal_id,
    status: juryCase.status,
    category: post?.category ?? "Tranh chấp giao dịch",
    redactedTitle: post?.redacted_title ?? "",
    redactedSummary: post?.redacted_summary ?? "",
    requiredJurors: null,
    selectedCount: null,
    acceptedCount: null,
    committedCount: resolved ? totalVotes : null,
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
 * Escalate a disputed deal to open unlimited-arbitrator voting (3-day default window, zero stake).
 * Immediately enters 'Voting_Hidden' so everyone except buyer and seller can inspect and vote.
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
      "Chỉ người mua hoặc người bán của giao dịch mới có thể gửi khiếu nại lên Hội đồng Trọng tài",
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
          "Giao dịch cần ở trạng thái tranh chấp để chuyển Hội đồng Trọng tài",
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
      "Giao dịch ở phiên bản hiện tại đã được chuyển lên Hội đồng Trọng tài",
    );

    const time = now();
    const caseId = randomUUID();
    const voteTtl = configVoteTtl(opts.voteTtlSeconds);
    const fixedStakeMinor = configFixedStakeMinor();
    const arbitrationFeeMinor = configArbitrationFeeMinor();

    await run(
      `INSERT INTO jury_cases(
         id, deal_id, deal_revision, initiator_account_id, initiator_side,
         status, required_jurors, fixed_stake_minor, arbitration_fee_minor,
         slashed_pool_minor, selection_round, reassign_count,
         invite_deadline, voting_deadline, settlement_status, created_at
       ) VALUES(?,?,?,?,?,'Voting_Hidden',0,?,?,'0',1,0,?,?,'PENDING',?)`,
      caseId,
      d.id,
      Number(d.revision),
      user.accountId,
      isBuyer ? "BUYER" : "SELLER",
      fixedStakeMinor,
      arbitrationFeeMinor,
      time,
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

    await log(
      d.id,
      user.address || user.accountId,
      "JuryCaseOpened",
      { caseId, initiatorSide: isBuyer ? "BUYER" : "SELLER", category },
      "parties",
    );

    const createdCase = await one("SELECT * FROM jury_cases WHERE id=?", caseId);
    const post = await one("SELECT * FROM jury_feed_posts WHERE id=?", postId);
    const result = formatCaseStatus(createdCase, post);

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
 * Case status endpoint: accessible to admin/staff or anyone EXCEPT the deal's buyer and seller.
 * Strictly hides vote counts while voting is in progress.
 */
export async function getJuryCaseStatus(user, caseId) {
  const isAdmin = Boolean(user && canAdmin(user));
  if (isAdmin) {
    insist(!user.disabled, 403, "Tài khoản đang bị hạn chế");
  } else {
    requireAccountUser(user);
  }
  const juryCase = await one("SELECT * FROM jury_cases WHERE id=?", string(caseId, 64));
  insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Trọng tài");
  const d = await deal(juryCase.deal_id);

  if (!isAdmin && (await isDealParty(user, d, juryCase))) {
    insist(
      false,
      403,
      "Người mua và người bán của giao dịch không được phép xem khiếu nại trên Hội đồng Trọng tài",
    );
  }

  const post = await one("SELECT * FROM jury_feed_posts WHERE case_id=?", juryCase.id);
  return formatCaseStatus(juryCase, post);
}

/**
 * Legacy invitations endpoint: empty under unlimited open arbitration.
 */
export async function listJurorInvitations(user) {
  requireAccountUser(user);
  return { items: [] };
}

export async function acceptInvitation(user, _caseId) {
  requireAccountUser(user);
  throw new ApiError(
    410,
    "Cơ chế mới cho phép mọi trọng tài (trừ người mua và người bán) bỏ phiếu trực tiếp mà không cần nhận lời mời.",
    "INVITATIONS_DISABLED",
  );
}

export async function declineInvitation(user, _caseId) {
  requireAccountUser(user);
  throw new ApiError(
    410,
    "Cơ chế mới không sử dụng lời mời phân công cố định.",
    "INVITATIONS_DISABLED",
  );
}

/**
 * Public dispute feed visible to everyone EXCEPT the deal's buyer and seller.
 * Never leaks live vote counts or voter identities while voting is active.
 */
export async function getJuryFeed(user, query) {
  requireAccountUser(user);
  const tabRaw = (query.get("tab") || "community").trim();
  const tab = ["assigned", "voted", "community", "resolved"].includes(tabRaw)
    ? tabRaw
    : "community";
  const q = (query.get("q") || "").trim().toLowerCase();
  const limit = integer(Number(query.get("limit") ?? 20), 1, 50);
  const offset = integer(Number(query.get("offset") ?? 0), 0, Number.MAX_SAFE_INTEGER);

  const searchSql = q
    ? " AND (lower(p.redacted_title) LIKE ? OR lower(p.redacted_summary) LIKE ? OR lower(p.category) LIKE ?)"
    : "";
  const searchArgs = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [];

  // Exclude deals where the authenticated user is the buyer, seller, or initiator
  const partyExcludeSql = `
    AND (c.initiator_account_id IS NULL OR c.initiator_account_id != ?)
    AND NOT EXISTS (
      SELECT 1 FROM account_wallets aw
      WHERE aw.account_id = ? AND (aw.address = d.buyer OR aw.address = d.seller)
    )
  `;
  const partyArgs = [user.accountId, user.accountId];

  let rows = [];
  let total = 0;

  if (tab === "assigned" || tab === "voted") {
    const countRow = await one(
      `SELECT COUNT(*) AS n
       FROM jury_feed_posts p
       JOIN jury_cases c ON c.id=p.case_id
       JOIN deals d ON d.id=c.deal_id
       JOIN jury_votes_commit v ON v.case_id=c.id AND v.juror_account_id=?
       WHERE 1=1
         ${partyExcludeSql}
         ${searchSql}`,
      user.accountId,
      ...partyArgs,
      ...searchArgs,
    );
    total = Number(countRow?.n ?? 0);
    rows = await all(
      `SELECT p.*, c.status AS case_status, c.voting_deadline, c.resolved_at,
              c.winner_side, c.buyer_votes, c.seller_votes,
              v.committed_at, v.stake_tx_hash, v.revealed_choice
       FROM jury_feed_posts p
       JOIN jury_cases c ON c.id=p.case_id
       JOIN deals d ON d.id=c.deal_id
       JOIN jury_votes_commit v ON v.case_id=c.id AND v.juror_account_id=?
       WHERE 1=1
         ${partyExcludeSql}
         ${searchSql}
       ORDER BY v.committed_at DESC, p.created_at DESC LIMIT ? OFFSET ?`,
      user.accountId,
      ...partyArgs,
      ...searchArgs,
      limit,
      offset,
    );
  } else if (tab === "resolved") {
    const countRow = await one(
      `SELECT COUNT(*) AS n
       FROM jury_feed_posts p
       JOIN jury_cases c ON c.id=p.case_id
       JOIN deals d ON d.id=c.deal_id
       WHERE c.status='Resolved'
         ${partyExcludeSql}
         ${searchSql}`,
      ...partyArgs,
      ...searchArgs,
    );
    total = Number(countRow?.n ?? 0);
    rows = await all(
      `SELECT p.*, c.status AS case_status, c.winner_side, c.buyer_votes, c.seller_votes,
              c.resolved_at, c.voting_deadline,
              v.committed_at, v.stake_tx_hash, v.revealed_choice
       FROM jury_feed_posts p
       JOIN jury_cases c ON c.id=p.case_id
       JOIN deals d ON d.id=c.deal_id
       LEFT JOIN jury_votes_commit v ON v.case_id=c.id AND v.juror_account_id=?
       WHERE c.status='Resolved'
         ${partyExcludeSql}
         ${searchSql}
       ORDER BY c.resolved_at DESC, p.created_at DESC LIMIT ? OFFSET ?`,
      user.accountId,
      ...partyArgs,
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
       JOIN deals d ON d.id=c.deal_id
       WHERE c.status IN (${placeholders})
         ${partyExcludeSql}
         ${searchSql}`,
      ...ACTIVE_JURY_STATUSES,
      ...partyArgs,
      ...searchArgs,
    );
    total = Number(countRow?.n ?? 0);
    rows = await all(
      `SELECT p.*, c.status AS case_status, c.voting_deadline,
              v.committed_at, v.stake_tx_hash
       FROM jury_feed_posts p
       JOIN jury_cases c ON c.id=p.case_id
       JOIN deals d ON d.id=c.deal_id
       LEFT JOIN jury_votes_commit v ON v.case_id=c.id AND v.juror_account_id=?
       WHERE c.status IN (${placeholders})
         ${partyExcludeSql}
         ${searchSql}
       ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`,
      user.accountId,
      ...ACTIVE_JURY_STATUSES,
      ...partyArgs,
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
    const hasVoted = Boolean(r.committed_at);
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
      votingDeadline: r.voting_deadline != null ? Number(r.voting_deadline) : null,
      resolvedAt: isResolved && r.resolved_at != null ? Number(r.resolved_at) : null,
      bookmarkCount: Number(r.bookmark_count ?? 0),
      helpfulCount: Number(r.helpful_count ?? 0),
      followCount: followCountsByPost.get(r.id) ?? 0,
      myEngagements: myEngagementsByPost.get(r.id) ?? [],
      hasVoted,
      myAssignmentStatus: hasVoted ? (isResolved ? "SETTLED" : "COMMITTED") : undefined,
      fixedStakeMinor: "0",
      estimatedFeeRewardMinor: "0",
    };

    if (isResolved) {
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
 * Arbitration courtroom payload accessible to ANY authenticated user EXCEPT the deal's buyer and seller.
 * Strictly hides vote counts and other voters' identities until Resolved.
 */
export async function getCourtroom(user, caseId) {
  requireAccountUser(user);
  const cleanCaseId = string(caseId, 64);

  const juryCase = await one("SELECT * FROM jury_cases WHERE id=?", cleanCaseId);
  insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Trọng tài");

  const d = await deal(juryCase.deal_id);
  insist(
    !(await isDealParty(user, d, juryCase)),
    403,
    "Người mua và người bán của giao dịch không được phép xem khiếu nại hoặc tham gia bỏ phiếu trong phòng trọng tài",
  );

  const [post, myCommitRow, evRows] = await Promise.all([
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
  const myAssignmentStatus = myCommitRow
    ? isResolved
      ? "SETTLED"
      : "COMMITTED"
    : "ACCEPTED";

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
    myAssignmentStatus,
    myStakeLockedMinor: "0",
    fixedStakeMinor: "0",
    stakeMinor: "0",
    stakeTxHash: myCommitRow?.stake_tx_hash ?? null,
    claimStatus: "NONE",
    claimableMinor: "0",
    claimTxHash: null,
    voteWalletAddress: myCommitRow?.wallet_address ?? null,
    extraFeePoolMinor: "0",
    estimatedBaseRewardMinor: "0",
    myCommit: myCommitRow
      ? {
          committedAt: Number(myCommitRow.committed_at),
          commitmentHash: myCommitRow.commitment_hash,
          stakeMinor: "0",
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
          myRewardMinor: "0",
          mySlashedMinor: "0",
          claimStatus: "NONE",
          claimableMinor: "0",
          claimTxHash: null,
          settlementAction: juryCase.settlement_action,
          resolvedAt: Number(juryCase.resolved_at),
        }
      : null,
  };
}

/**
 * Stream raw evidence bytes to admin/staff or any non-party user (buyer and seller are excluded).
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
  insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Trọng tài");
  const d = await deal(juryCase.deal_id);

  if (!isAdmin && (await isDealParty(user, d, juryCase))) {
    insist(
      false,
      403,
      "Người mua và người bán không thể xem bằng chứng qua cổng Hội đồng Trọng tài",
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
 * Preflight check for zero-stake contract-signed voting from a linked Stellar wallet.
 * Only checks wallet activation, XLM fee gas, non-party status, and open 3-day window.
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
  insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Trọng tài");

  const d = await deal(juryCase.deal_id);
  insist(
    !(await isDealParty(user, d, juryCase)),
    403,
    "Người mua và người bán của giao dịch không được phép bỏ phiếu cho khiếu nại này",
  );

  const acctRow = await one(
    "SELECT trading_restricted FROM accounts WHERE id=?",
    user.accountId,
  );
  insist(!acctRow?.trading_restricted, 403, "Tài khoản đang bị hạn chế");

  const existingVote = await one(
    "SELECT 1 FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
    cleanCaseId,
    user.accountId,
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

  const issuer = usdcIssuer();
  let errorCode = null;
  let message = "Ví Stellar đã sẵn sàng ký xác nhận hợp đồng bỏ phiếu (không cần cược tiền)";
  let acct = null;
  let juryChain = null;

  if (!targetWallet || !ownsWallet(user, targetWallet)) {
    errorCode = "WALLET_LINK_REQUIRED";
    message = "Tài khoản chưa liên kết ví Stellar để ký xác nhận hợp đồng bỏ phiếu";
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
    } else if (BigInt(acct.spendableXlmStroops) < BigInt(JURY_ESTIMATED_FEE_STROOPS)) {
      errorCode = "INSUFFICIENT_XLM_RESERVE_OR_FEE";
      message = "Số dư XLM khả dụng không đủ để trả phí mạng Soroban";
    } else if (!juryChain) {
      errorCode = "JURY_CONTRACT_UNAVAILABLE";
      message = "Hợp đồng Hội đồng Trọng tài trên Soroban chưa sẵn sàng";
    } else if (existingVote) {
      errorCode = "ALREADY_VOTED";
      message = "Bạn đã ký xác nhận bỏ phiếu cho khiếu nại này rồi";
    } else if (juryCase.status !== "Voting_Hidden") {
      errorCode = "VOTING_NOT_OPEN";
      message = "Phiên bỏ phiếu hiện chưa mở hoặc đã kết thúc";
    } else if (Number(juryCase.voting_deadline) <= now()) {
      errorCode = "VOTING_DEADLINE_EXPIRED";
      message = "Đã hết thời hạn bỏ phiếu 3 ngày";
    }
  }

  return {
    ok: errorCode === null,
    errorCode,
    message,
    caseId: cleanCaseId,
    walletAddress: targetWallet,
    linkedWallets,
    contractId: juryChain?.contractId || "",
    usdcIssuer: issuer,
    stakeMinor: "0",
    fixedStakeMinor: "0",
    estimatedFeeStroops: JURY_ESTIMATED_FEE_STROOPS,
    changeTrustReserveStroops: "0",
    requiredXlmStroops: JURY_ESTIMATED_FEE_STROOPS,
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

export const preflightVote = preflightVoteStake;

/**
 * Prepare a coordinator-co-signed Soroban cast_vote transaction (zero stake) for the voter's wallet.
 */
async function persistConfirmedVoteCommit({
  caseId,
  accountId,
  walletAddress,
  txHash,
  commitmentHash,
  sealedEnvelope,
  user,
}) {
  return atomic(async () => {
    const time = now();
    const juryCase = await one(
      "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      caseId,
    );
    insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Trọng tài");
    const d = await deal(juryCase.deal_id);
    insist(
      !(await isDealParty(user, d, juryCase)),
      403,
      "Người mua và người bán không thể bỏ phiếu cho giao dịch của mình",
    );
    insist(
      ["Voting_Hidden", "Tallying", "Timeout_Reassign"].includes(juryCase.status),
      409,
      "Phiên bỏ phiếu không còn mở để ghi nhận phiếu",
    );

    await run("UPDATE jury_intents SET status='Confirmed' WHERE hash=?", txHash);

    const existingCommit = await one(
      "SELECT * FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
      caseId,
      accountId,
    );
    if (!existingCommit) {
      await run(
        `INSERT INTO jury_votes_commit(
           case_id, juror_account_id, commitment_hash, sealed_envelope,
           revealed_choice, committed_at, revealed_at,
           wallet_address, stake_minor, stake_tx_hash
         ) VALUES(?,?,?,?,NULL,?,NULL,?,?,?)`,
        caseId,
        accountId,
        commitmentHash,
        sealedEnvelope,
        time,
        walletAddress,
        "0",
        txHash,
      );
    }

    await ensureProfileRow(accountId);

    return {
      committedAt: Number(existingCommit?.committed_at ?? time),
      caseStatus: juryCase.status,
    };
  });
}

async function resolvePendingVoteIntent(pendingIntent, cleanCaseId, user, provider) {
  let txStatus = null;
  try {
    const juryChain = await provider();
    txStatus = await juryChain.status(pendingIntent.hash);
  } catch {
    txStatus = null;
  }

  const statusValue = txStatus?.status ?? "NOT_FOUND";
  if (statusValue === "FAILED") {
    await run(
      "UPDATE jury_intents SET status='Failed' WHERE hash=? AND status='Submitted'",
      pendingIntent.hash,
    );
    return;
  }

  if (statusValue === "NOT_FOUND") {
    if (Number(pendingIntent.expires) <= now()) {
      await run(
        "UPDATE jury_intents SET status='Expired' WHERE hash=? AND status='Submitted'",
        pendingIntent.hash,
      );
      return;
    }
    insist(
      false,
      409,
      "Đang có giao dịch ký phiếu chờ xác nhận trên Stellar",
      "PENDING_TX_IN_FLIGHT",
    );
  }

  if (statusValue === "SUCCESS") {
    const existingCommit = await one(
      "SELECT 1 FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
      cleanCaseId,
      user.accountId,
    );
    if (existingCommit) {
      await run(
        "UPDATE jury_intents SET status='Confirmed' WHERE hash=? AND status='Submitted'",
        pendingIntent.hash,
      );
      insist(false, 409, "Bạn đã ký bỏ phiếu cho khiếu nại này rồi");
    }

    const pendingPayload = JSON.parse(pendingIntent.payload || "{}");
    if (pendingPayload.sealedEnvelope && pendingPayload.commitmentHash) {
      await persistConfirmedVoteCommit({
        caseId: cleanCaseId,
        accountId: user.accountId,
        walletAddress: pendingIntent.actor,
        txHash: pendingIntent.hash,
        commitmentHash: pendingPayload.commitmentHash,
        sealedEnvelope: pendingPayload.sealedEnvelope,
        user,
      });
      insist(false, 409, "Bạn đã ký bỏ phiếu cho khiếu nại này rồi");
    }

    await run(
      "UPDATE jury_intents SET status='Failed' WHERE hash=? AND status='Submitted'",
      pendingIntent.hash,
    );
    insist(
      false,
      409,
      "Giao dịch ký phiếu trước đó đã xác nhận trên Stellar nhưng chưa lưu được niêm phong (lệnh treo đã được xóa). Nếu ví này đã ghi phiếu on-chain, vui lòng bỏ phiếu bằng ví khác hoặc tạo khiếu nại mới.",
      "ORPHANED_ONCHAIN_VOTE",
    );
  }

  insist(
    false,
    409,
    "Đang có giao dịch ký phiếu chờ xác nhận trên Stellar",
    "PENDING_TX_IN_FLIGHT",
  );
}

export async function prepareVoteStake(
  user,
  caseId,
  body = {},
  provider = juryContract,
) {
  requireAccountUser(user);
  sealKey();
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
  insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Trọng tài");
  const d = await deal(juryCase.deal_id);
  insist(
    !(await isDealParty(user, d, juryCase)),
    403,
    "Người mua và người bán của giao dịch không được phép bỏ phiếu cho khiếu nại này",
  );
  insist(
    juryCase.status === "Voting_Hidden",
    409,
    "Phiên bỏ phiếu hiện chưa mở hoặc đã kết thúc",
  );
  insist(
    Number(juryCase.voting_deadline) > now(),
    409,
    "Đã hết thời hạn bỏ phiếu 3 ngày",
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
  insist(!dupJuror, 409, "Bạn đã ký bỏ phiếu cho khiếu nại này rồi");
  insist(
    !dupWallet,
    409,
    "Ví Stellar này đã được sử dụng để bỏ phiếu cho khiếu nại này",
  );

  const payloadObj = { walletAddress, commitmentHash, stakeMinor: "0" };
  const payloadStr = JSON.stringify(payloadObj);

  const reusedPrev = await atomic(async () => {
    const prev = await one(
      `SELECT * FROM jury_intents
       WHERE case_id=? AND account_id=? AND action IN ('cast_vote','stake_vote') AND status IN ('Prepared','Submitted')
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
      return { _pendingSubmitted: prev };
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

  if (reusedPrev?._pendingSubmitted) {
    await resolvePendingVoteIntent(reusedPrev._pendingSubmitted, cleanCaseId, user, provider);
  } else if (reusedPrev) {
    return {
      hash: reusedPrev.hash,
      xdr: reusedPrev.xdr,
      status: reusedPrev.status,
      expires: Number(reusedPrev.expires),
      feeStroops: JURY_ESTIMATED_FEE_STROOPS,
      stakeMinor: "0",
      walletAddress,
      commitmentHash,
      caseIdHash: caseIdToHashHex(cleanCaseId),
    };
  }

  const pf = await preflightVoteStake(user, cleanCaseId, walletAddress, provider);
  insist(pf.ok, 409, pf.message, pf.errorCode);

  const juryChain = await provider();
  const caseIdHex = caseIdToHashHex(cleanCaseId);
  const tx = await juryChain.prepare(caseIdHex, walletAddress, "cast_vote", {
    juror: walletAddress,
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
    insist(!freshDup, 409, "Bạn đã ký bỏ phiếu cho khiếu nại này rồi");
    insist(
      !freshDupWallet,
      409,
      "Ví Stellar này đã được sử dụng để bỏ phiếu cho khiếu nại này",
    );

    const concurrent = await one(
      `SELECT * FROM jury_intents
       WHERE case_id=? AND account_id=? AND action IN ('cast_vote','stake_vote') AND status IN ('Prepared','Submitted')
       ORDER BY created DESC LIMIT 1`,
      cleanCaseId,
      user.accountId,
    );
    if (concurrent) {
      if (concurrent.status === "Submitted") {
        insist(
          false,
          409,
          "Đang có giao dịch ký phiếu chờ xác nhận trên Stellar",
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
      "UPDATE jury_intents SET status='Expired' WHERE case_id=? AND account_id=? AND action IN ('cast_vote','stake_vote') AND status='Prepared'",
      cleanCaseId,
      user.accountId,
    );
    await run(
      "DELETE FROM jury_intents WHERE hash=? AND status IN ('Expired','Failed')",
      tx.hash,
    );
    await run(
      `INSERT INTO jury_intents(hash, case_id, account_id, actor, action, xdr, signed, status, expires, created, payload)
       VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(hash) DO NOTHING`,
      tx.hash,
      cleanCaseId,
      user.accountId,
      walletAddress,
      "cast_vote",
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
      stakeMinor: "0",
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
    stakeMinor: "0",
    walletAddress,
    commitmentHash,
    caseIdHash: caseIdHex,
  };
}

export const prepareVote = prepareVoteStake;

/**
 * Verify and submit signed cast_vote XDR to Soroban, confirm on-chain,
 * and persist sealed vote commitment. Never leaks vote counts or auto-tallies early.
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
    intent &&
      intent.account_id === user.accountId &&
      (intent.action === "cast_vote" || intent.action === "stake_vote"),
    403,
    "Không tìm thấy lệnh ký phiếu hợp lệ",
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
    const [existingVote, juryCase] = await Promise.all([
      one(
        "SELECT committed_at, commitment_hash, stake_tx_hash, wallet_address FROM jury_votes_commit WHERE case_id=? AND juror_account_id=?",
        cleanCaseId,
        user.accountId,
      ),
      one("SELECT status FROM jury_cases WHERE id=?", cleanCaseId),
    ]);
    return {
      ok: true,
      status: "Confirmed",
      caseId: cleanCaseId,
      committedAt: Number(existingVote?.committed_at ?? now()),
      commitmentHash: existingVote?.commitment_hash ?? computedCommitment,
      voteTxHash: existingVote?.stake_tx_hash ?? hash,
      stakeTxHash: existingVote?.stake_tx_hash ?? hash,
      stakeMinor: "0",
      walletAddress: existingVote?.wallet_address ?? intent.actor,
      caseStatus: juryCase?.status ?? "Voting_Hidden",
      autoTallied: false,
    };
  }

  insist(
    intent.status === "Prepared" || intent.status === "Submitted",
    409,
    "Lệnh ký phiếu không ở trạng thái chờ gửi",
  );

  const sealedEnvelope = encryptSealedEnvelope({ choice, salt });
  const juryChain = await provider();
  if (intent.status === "Prepared") {
    insist(
      Number(intent.expires) >= now(),
      409,
      "Lệnh ký phiếu đã hết hạn, vui lòng chuẩn bị lại",
      "INTENT_EXPIRED",
    );
    juryChain.verify(signedXdr, intent);
    const submittedPayload = JSON.stringify({ ...payload, sealedEnvelope });
    await run(
      "UPDATE jury_intents SET signed=?, status='Submitted', payload=? WHERE hash=? AND status='Prepared'",
      signedXdr,
      submittedPayload,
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
        "Giao dịch ký phiếu bị từ chối trên Stellar",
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

  const commitOutcome = await persistConfirmedVoteCommit({
    caseId: cleanCaseId,
    accountId: user.accountId,
    walletAddress: intent.actor,
    txHash: hash,
    commitmentHash: computedCommitment,
    sealedEnvelope,
    user,
  });

  return {
    ok: true,
    status: "Confirmed",
    caseId: cleanCaseId,
    committedAt: commitOutcome.committedAt,
    commitmentHash: computedCommitment,
    voteTxHash: hash,
    stakeTxHash: hash,
    stakeMinor: "0",
    walletAddress: intent.actor,
    caseStatus: commitOutcome.caseStatus,
    autoTallied: false,
  };
}

export const submitVote = submitVoteStake;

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

  const unanimous = minorityCommits.length === 0 && commits.length > 0;
  const repGain = unanimous ? 15 : 10;

  for (const mc of minorityCommits) {
    const profile = await ensureProfileRow(mc.juror_account_id);
    const nextRep = Math.max(0, Number(profile.reputation_score) - 5);
    await run(
      `UPDATE juror_profiles
       SET reputation_score=?, cases_voted=cases_voted+1, updated_at=?
       WHERE account_id=?`,
      nextRep,
      time,
      mc.juror_account_id,
    );
  }

  for (const maj of majorityCommits) {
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
      title: "Phán quyết Hội đồng Trọng tài đã được công bố",
      message: `Vụ việc "${post?.redacted_title || caseId}" đã có kết quả ${buyerVotes}-${sellerVotes}.`,
      href: `/app/jury/history`,
      metadata: { caseId, winnerSide, buyerVotes, sellerVotes },
      createdAt: time,
    }).catch(() => {});
  }

  return one("SELECT * FROM jury_cases WHERE id=?", caseId);
}

/**
 * Reveal all sealed votes, settle on Soroban when on-chain votes exist,
 * update voter reputation, and trigger deal settlement.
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
    const prep = await atomic(async () => {
      const juryCase = await one(
        "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
        caseId,
      );
      insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Trọng tài");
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
        "Kết quả đang hòa phiếu, cần thêm trọng tài bỏ phiếu phân thắng bại",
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

    return atomic(async () => {
      const juryCase = await one(
        "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
        caseId,
      );
      insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Trọng tài");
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
        time: now(),
      });
    });
  } finally {
    inFlightTallies.delete(caseId);
  }
}

export async function prepareClaimReward(user, _caseId, _body = {}) {
  requireAccountUser(user);
  throw new ApiError(
    410,
    "Cơ chế trọng tài hiện tại không cược tiền và không có khoản rút cược/thưởng.",
    "STAKE_NOT_REQUIRED",
  );
}

export async function submitClaimReward(user, _caseId, _body = {}) {
  requireAccountUser(user);
  throw new ApiError(
    410,
    "Cơ chế trọng tài hiện tại không cược tiền và không có khoản rút cược/thưởng.",
    "STAKE_NOT_REQUIRED",
  );
}

/**
 * Submit a blind vote commitment during Voting_Hidden (off-chain helper / unit compatibility).
 * Enforces non-party restriction and never reveals vote counts.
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
    insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Trọng tài");
    const d = await deal(juryCase.deal_id);
    insist(
      !(await isDealParty(user, d, juryCase)),
      403,
      "Người mua và người bán không được phép bỏ phiếu cho giao dịch của mình",
    );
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
         revealed_choice, committed_at, revealed_at, stake_minor
       ) VALUES(?,?,?,?,NULL,?,NULL,'0')`,
      cleanCaseId,
      user.accountId,
      commitmentHash,
      sealedEnvelope,
      time,
    );
    await ensureProfileRow(user.accountId);

    return {
      committedAt: time,
      caseStatus: juryCase.status,
    };
  });

  return {
    ok: true,
    caseId: cleanCaseId,
    committedAt: commitOutcome.committedAt,
    commitmentHash,
    caseStatus: commitOutcome.caseStatus,
    autoTallied: false,
  };
}

/**
 * Reveal manual commitment or trigger deadline-based reveal & tally after the 3-day voting window.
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
    insist(juryCase, 404, "Không tìm thấy hồ sơ Hội đồng Trọng tài");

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
      const unrevealedManual = await one(
        "SELECT COUNT(*) AS n FROM jury_votes_commit WHERE case_id=? AND sealed_envelope IS NULL AND revealed_choice IS NULL",
        cleanCaseId,
      );
      if (
        time >= Number(juryCase.voting_deadline) &&
        Number(unrevealedManual?.n ?? 0) === 0
      ) {
        return { kind: "TALLY" };
      }
      return {
        kind: "DONE",
        response: { ok: true, status: juryCase.status, winnerSide: null },
      };
    }

    if (juryCase.status === "Tallying") {
      return { kind: "TALLY" };
    }

    insist(
      juryCase.status === "Voting_Hidden" && time >= Number(juryCase.voting_deadline),
      409,
      "Chưa đến hạn kết thúc bỏ phiếu (mặc định 3 ngày)",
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
 * Tally votes when the 3-day voting deadline expires.
 * Extends deadline automatically if zero votes or a tie occurred.
 */
export async function processCaseTimeouts(caseId, opts = {}) {
  const outcome = await atomic(async () => {
    const juryCase = await one(
      "SELECT * FROM jury_cases WHERE id=?" + (isPostgres() ? " FOR UPDATE" : ""),
      caseId,
    );
    if (!juryCase || juryCase.status === "Resolved") return null;

    const time = now();
    if (juryCase.status === "Tallying") {
      return { caseId, needsTally: "RESUME_TALLY" };
    }

    if (
      ["Voting_Hidden", "Open", "Juror_Selection", "Timeout_Reassign"].includes(juryCase.status) &&
      time >= Number(juryCase.voting_deadline)
    ) {
      const commits = await all(
        "SELECT sealed_envelope, revealed_choice FROM jury_votes_commit WHERE case_id=?",
        caseId,
      );

      if (commits.length === 0) {
        const nextDeadline = time + configVoteTtl(opts.voteTtlSeconds);
        await run(
          "UPDATE jury_cases SET status='Voting_Hidden', voting_deadline=?, reassign_count=reassign_count+1 WHERE id=?",
          nextDeadline,
          caseId,
        );
        return { caseId, action: "EXTENDED_NO_VOTES", votingDeadline: nextDeadline };
      }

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

      if (canAuto && buyers === sellers) {
        const ext = Math.min(86400, configVoteTtl(opts.voteTtlSeconds));
        const nextDeadline = time + ext;
        await run(
          "UPDATE jury_cases SET status='Voting_Hidden', voting_deadline=?, reassign_count=reassign_count+1 WHERE id=?",
          nextDeadline,
          caseId,
        );
        return { caseId, action: "EXTENDED_TIE", votingDeadline: nextDeadline };
      }

      return { caseId, needsTally: "DEADLINE_TALLIED" };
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
 * Worker sweep processing all due voting deadlines.
 */
export async function processJuryTimeouts(opts = {}) {
  const time = now();
  const dueCases = await all(
    `SELECT id
     FROM jury_cases
     WHERE status IN ('Open','Juror_Selection','Voting_Hidden','Tallying','Timeout_Reassign')
       AND (voting_deadline <= ? OR status = 'Tallying')
     LIMIT 25`,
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
 * Return voter's own vote history. Vote counts & split are only shown after Resolved.
 */
export async function getJurorHistory(user) {
  requireAccountUser(user);
  const rows = await all(
    `SELECT
       v.case_id, v.committed_at, v.revealed_choice, v.wallet_address, v.stake_tx_hash,
       c.status AS case_status, c.winner_side, c.buyer_votes, c.seller_votes, c.resolved_at,
       p.category, p.redacted_title, p.amount_band
     FROM jury_votes_commit v
     JOIN jury_cases c ON c.id=v.case_id
     JOIN jury_feed_posts p ON p.case_id=c.id
     WHERE v.juror_account_id=?
     ORDER BY COALESCE(c.resolved_at, v.committed_at) DESC
     LIMIT 100`,
    user.accountId,
  );

  const items = rows.map((r) => {
    const isResolved = r.case_status === "Resolved" && r.winner_side != null;
    const totalVotes = isResolved
      ? Number(r.buyer_votes ?? 0) + Number(r.seller_votes ?? 0)
      : 0;
    const maxVotes = isResolved
      ? Math.max(Number(r.buyer_votes ?? 0), Number(r.seller_votes ?? 0))
      : 0;
    const isUnanimous = isResolved && maxVotes === totalVotes && totalVotes > 0;
    const voteSplit = isResolved
      ? `${Math.max(Number(r.buyer_votes), Number(r.seller_votes))}-${Math.min(Number(r.buyer_votes), Number(r.seller_votes))}`
      : null;

    const isMajority = isResolved && r.revealed_choice === r.winner_side;
    const reputationDelta = isResolved
      ? isMajority
        ? isUnanimous
          ? 15
          : 10
        : -5
      : 0;

    return {
      assignmentId: `${r.case_id}:${user.accountId}`,
      caseId: r.case_id,
      category: r.category,
      redactedTitle: r.redacted_title,
      amountBand: r.amount_band,
      status: isResolved ? "SETTLED" : "COMMITTED",
      myChoice: isResolved ? (r.revealed_choice ?? null) : null,
      winnerSide: isResolved ? r.winner_side : null,
      voteSplit,
      isUnanimous,
      baseRewardMinor: "0",
      slashingBonusMinor: "0",
      totalEarnedMinor: "0",
      slashedMinor: "0",
      stakeMinor: "0",
      stakeTxHash: r.stake_tx_hash ?? null,
      claimStatus: "NONE",
      claimableMinor: "0",
      claimTxHash: null,
      claimedAt: null,
      voteWalletAddress: r.wallet_address ?? null,
      reputationDelta,
      resolvedAt: r.resolved_at != null ? Number(r.resolved_at) : null,
      settledAt: r.resolved_at != null ? Number(r.resolved_at) : null,
    };
  });

  return { items };
}
