import { randomUUID } from "node:crypto";
import {
  amount,
  digest,
  insist,
  integer,
  networkName,
  now,
  secret,
  string,
} from "./common.mjs";
import { canAdmin, emailAddress, ensureTradingAllowed, ownsWallet, privileged, walletScope } from "./accounts.mjs";
import { alert, all, atomic, jsonText, log, one, run } from "./db.mjs";
import { sendDealInvitationNotification } from "./notifications.mjs";
import {
  computeIndicativeVnd,
  computeQuoteBindingHash,
  computeVndQuoteMath,
  fetchFxSnapshot,
  formatRateDisplay,
  fxConfig,
  signQuoteHmac,
} from "./fx.mjs";
import { getContractRegistry } from "./stellar.mjs";

export const final = (phase) =>
  ["Released", "Refunded", "Split", "Cancelled"].includes(phase);
const casePhases = [
  "Disputed",
  "ReturnRequired",
  "ReturnInspect",
  "ReturnDisputed",
];

export function resolverReviewDue(phase, changedAt, reviewSeconds) {
  return phase === "Disputed" || phase === "ReturnDisputed"
    ? Number(changedAt) + reviewSeconds
    : null;
}

export async function operationalDeals(address = null) {
  const rows = await all(
    `SELECT d.id,d.phase,d.deadline,d.revision,d.assigned,d.checked,d.created,t.body,
      (SELECT max(e.at) FROM events e WHERE e.deal=d.id AND e.kind='EscrowConfirmed') AS changed
     FROM deals d JOIN terms t ON t.deal=d.id AND t.version=d.version
     ${address ? "WHERE d.assigned=?" : ""} ORDER BY d.created DESC`,
    ...(address ? [address] : []),
  );
  return rows.map(({ body, changed, created, ...row }) => ({
    ...row,
    reviewDue: resolverReviewDue(row.phase, changed ?? created, JSON.parse(body).review),
  }));
}

function formatQuoteRow(q) {
  if (!q) return null;
  const expired = q.status === "Active" && Number(q.expires_at) <= now();
  return {
    id: q.id,
    deal: q.deal,
    termsVersion: Number(q.terms_version),
    termsHash: q.terms_hash,
    bindingHash: q.binding_hash,
    priceVnd: q.price_vnd,
    fxRateNum: q.fx_rate_num,
    fxRateDen: q.fx_rate_den,
    fxRateDisplay: formatRateDisplay(q.fx_rate_num, q.fx_rate_den),
    spreadBps: Number(q.spread_bps),
    rawUsdcMinor: q.raw_usdc_minor,
    roundedUsdcMinor: q.rounded_usdc_minor,
    roundingMode: q.rounding_mode,
    sources: JSON.parse(q.sources_json),
    fetchedAt: Number(q.fetched_at),
    expiresAt: Number(q.expires_at),
    status: expired ? "Expired" : q.status,
  };
}

export async function deal(id) {
  const d = await one(
    "SELECT d.*,t.body,t.hash FROM deals d JOIN terms t ON t.deal=d.id AND t.version=d.version WHERE d.id=?",
    id,
  );
  insist(d, 404, "Không tìm thấy giao dịch");
  const { body, invite, invite_token, invite_email_hash, return_delivery, ...safe } = d;
  const parsedTerms = JSON.parse(body);
  const qRow = d.quote_id
    ? await one("SELECT * FROM quotes WHERE id=?", d.quote_id)
    : null;
  const activeQuote = formatQuoteRow(qRow);
  const escrowAsset = d.escrow_asset || parsedTerms.escrowAsset || parsedTerms.asset || "XLM";
  const escrowIssuer = d.escrow_issuer ?? parsedTerms.escrowIssuer ?? null;
  const tokenContract = d.token_contract ?? parsedTerms.tokenContract ?? null;
  const pricingMode = d.pricing_mode || parsedTerms.pricingMode || "ASSET_FIXED";
  const amountMinor =
    d.funded_amount_minor ||
    d.amount_minor ||
    (pricingMode === "VND_QUOTED"
      ? activeQuote?.roundedUsdcMinor ?? null
      : parsedTerms.amount);

  return {
    ...safe,
    inviteRestricted: Boolean(invite_email_hash),
    escrowAsset,
    escrowIssuer,
    tokenContract,
    pricingMode,
    displayCurrency: d.display_currency || "VND",
    amountMinor,
    quotedVnd: d.quoted_vnd ?? parsedTerms.amountVnd ?? null,
    fundedAmountMinor: d.funded_amount_minor ?? null,
    buyerUnclaimedMinor: d.buyer_unclaimed_minor ?? null,
    sellerUnclaimedMinor: d.seller_unclaimed_minor ?? null,
    payoutCheckedLedger: d.payout_checked_ledger ?? null,
    quoteId: d.quote_id ?? null,
    activeQuote,
    terms: parsedTerms,
  };
}

export function access(user, d) {
  insist(
    ownsWallet(user, d.seller) ||
      ownsWallet(user, d.buyer) ||
      (!user.disabled && canAdmin(user)) ||
      (user.resolver && !user.disabled && user.address === d.assigned),
    403,
    "Không có quyền xem hồ sơ",
  );
}

function seller(user, d) {
  insist(d.seller === user.address, 403, "Cần người bán");
}

export async function currentPolicy() {
  const row = await one("SELECT * FROM policy ORDER BY version DESC LIMIT 1");
  return { version: row.version, ...JSON.parse(row.body) };
}

export async function policyUpdate(user, b) {
  privileged(user, true);
  const { version, ...p } = await currentPolicy();
  for (const key of Object.keys(p))
    p[key] = integer(b[key] ?? p[key], key === "reserve" ? 60 : 1, 2592000);
  await run("INSERT INTO policy VALUES(?,?)", version + 1, JSON.stringify(p));
  await log(
    null,
    user.address,
    "PolicyChanged",
    { version: version + 1 },
    "staff",
  );
  return currentPolicy();
}

async function resolveTermsSpec(b, p) {
  const reg = await getContractRegistry();
  const requestedMode = b.pricingMode ? string(b.pricingMode, 32) : null;
  const requestedAsset = b.escrowAsset
    ? string(b.escrowAsset, 16).toUpperCase()
    : null;

  let pricingMode = requestedMode;
  if (!pricingMode) {
    if (b.amountVnd !== undefined && b.amount === undefined) {
      pricingMode = "VND_QUOTED";
    } else if (requestedAsset === "USDC") {
      pricingMode = "USDC_FIXED";
    } else if (requestedAsset === "XLM") {
      pricingMode = "XLM_FIXED";
    } else if (reg.some((c) => c.status === "active" && c.assetCode === "USDC")) {
      pricingMode = "USDC_FIXED";
    } else {
      pricingMode = "XLM_FIXED";
    }
  }
  insist(
    ["USDC_FIXED", "VND_QUOTED", "XLM_FIXED", "ASSET_FIXED"].includes(
      pricingMode,
    ),
    400,
    "Chế độ định giá không hợp lệ",
  );

  const targetAsset = pricingMode === "ASSET_FIXED"
    ? requestedAsset || "XLM"
    : pricingMode === "XLM_FIXED" ? "XLM" : "USDC";
  insist(
    ["USDC", "XLM"].includes(targetAsset) &&
      (!requestedAsset || requestedAsset === targetAsset),
    400,
    "Tài sản ký quỹ không khớp chế độ định giá",
  );

  let cfg = reg.find((c) => c.assetCode === targetAsset && c.status === "active");
  if (reg.length > 0 || targetAsset === "USDC") {
    insist(
      cfg && cfg.status === "active",
      409,
      "Tài sản hoặc hợp đồng chưa được kích hoạt cho giao dịch mới",
    );
  } else {
    cfg = {
      contractId: null,
      assetCode: "XLM",
      issuer: null,
      tokenContractId: null,
    };
  }

  const fxCfg = fxConfig();
  let minorAmount = "0";
  let priceVnd = null;
  if (pricingMode === "VND_QUOTED") {
    insist(b.amountVnd !== undefined, 400, "Thiếu giá trị VND");
    priceVnd = amount(String(b.amountVnd), 1n);
  } else {
    minorAmount = amount(b.amount);
  }

  return {
    cfg,
    t: {
      title: string(b.title, 160),
      description: string(b.description),
      quantity: integer(b.quantity, 1, 100000),
      condition: string(b.condition, 1000),
      commitments: string(b.commitments),
      returnTerms: string(b.returnTerms),
      amount: minorAmount,
      amountVnd: priceVnd,
      asset: cfg.assetCode,
      escrowAsset: cfg.assetCode,
      escrowIssuer: cfg.issuer,
      tokenContract: cfg.tokenContractId,
      contractId: cfg.contractId,
      decimals: 7,
      pricingMode,
      displayCurrency: "VND",
      maxSlippageBps:
        b.maxSlippageBps !== undefined
          ? integer(b.maxSlippageBps, 0, 2000)
          : fxCfg.maxSlippageBps,
      quoteTtlSeconds: fxCfg.quoteTtlSeconds,
      network: networkName(),
      fee: "0",
      inspection: integer(b.inspection ?? p.inspection, 1, 2592000),
      ship_window: integer(b.ship_window ?? p.ship_window, 1, 2592000),
      return_window: p.return_window,
      reserve: p.reserve,
      review: p.review,
      invite: p.invite,
      policy: p.version,
    },
  };
}

async function storeTerms(id, version, t) {
  const body = JSON.stringify(t);
  await run(
    "INSERT INTO terms VALUES(?,?,?,?)",
    id,
    version,
    digest(JSON.stringify([id, version, t])),
    body,
  );
}

export async function create(user, b) {
  insist(!user.disabled, 403, "Tài khoản bị hạn chế");
  const key = string(b.requestId, 100, 8),
    hash = digest(JSON.stringify(b));
  const policy = await currentPolicy();
  const { cfg, t } = await resolveTermsSpec(b, policy);
  return atomic(async () => {
    const previous = await one(
      "SELECT * FROM replay WHERE actor=? AND key=?",
      user.address,
      key,
    );
    if (previous) {
      insist(
        previous.body_hash === hash,
        409,
        "Mã yêu cầu đã dùng cho nội dung khác",
      );
      return JSON.parse(previous.result);
    }
    await ensureTradingAllowed(user);
    const id = secret(),
      invitation = secret();
    await run(
      `INSERT INTO deals(
        id,seller,invite,invite_token,invite_until,created,
        escrow_asset,escrow_issuer,token_contract,pricing_mode,display_currency,amount_minor,quoted_vnd
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      user.address,
      digest(invitation),
      invitation,
      now() + t.invite,
      now(),
      cfg.assetCode,
      cfg.issuer,
      cfg.tokenContractId,
      t.pricingMode,
      "VND",
      t.pricingMode === "VND_QUOTED" ? null : t.amount,
      t.amountVnd,
    );
    await storeTerms(id, 1, t);
    await log(id, user.address, "Created", {
      version: 1,
      pricingMode: t.pricingMode,
      escrowAsset: cfg.assetCode,
    });
    const result = {
      id,
      invitation,
      version: 1,
      pricingMode: t.pricingMode,
      escrowAsset: cfg.assetCode,
    };
    await run(
      "INSERT INTO replay VALUES(?,?,?,?)",
      user.address,
      key,
      hash,
      JSON.stringify(result),
    );
    return result;
  });
}

export async function sellerInvitation(user, id) {
  const row = await one(
    "SELECT seller,phase,invite,invite_token,invite_until FROM deals WHERE id=?",
    id,
  );
  insist(row, 404, "Không tìm thấy giao dịch");
  seller(user, row);
  if (!row.invite || row.invite_until <= now() || !["AwaitingBuyer", "Reserved"].includes(row.phase)) {
    return { invitation: null, expiresAt: row.invite_until };
  }
  const replay = row.invite_token ? null : await one(
    `SELECT result FROM replay WHERE actor=? AND ${jsonText("result", "id")}=?`,
    row.seller, id,
  );
  const token = row.invite_token ?? (replay && JSON.parse(replay.result).invitation);
  const current = typeof token === "string" && digest(token) === row.invite;
  return {
    invitation: current ? token : null,
    expiresAt: row.invite_until,
    ...(current ? {} : { requiresOriginalLink: true }),
  };
}

export async function restoreSellerInvitation(user, id, body) {
  insist(!user.disabled, 403, "Tài khoản bị hạn chế");
  const d = await deal(id);
  seller(user, d);
  const token = string(body.invitation, 128);
  const result = await run(
    `UPDATE deals SET invite_token=? WHERE id=? AND invite=? AND invite_until>?
     AND phase IN ('AwaitingBuyer','Reserved')`,
    token, id, digest(token), now(),
  );
  insist(result.changes, 409, "Liên kết này không còn hiệu lực");
  return { invitation: token };
}

async function invitation(token) {
  const row = await one(
    "SELECT id FROM deals WHERE invite=? AND invite_until>? AND phase IN ('AwaitingBuyer','Reserved')",
    digest(string(token, 128)),
    now(),
  );
  insist(row, 404, "Lời mời đã dùng, hết hạn hoặc không hợp lệ");
  return deal(row.id);
}

async function requireInviteRecipient(user, d, token) {
  if (!d.inviteRestricted || ownsWallet(user, d.seller)) return;
  const row = await one("SELECT invite_email_hash FROM deals WHERE id=? AND invite=?", d.id, digest(token));
  insist(user.email_verified_at && user.email && row?.invite_email_hash === digest(user.email),
    403, "Lời mời này cần tài khoản có email đã xác minh mà người bán đã chọn");
}

export async function recordInviteOpen(token, identity) {
  const d = await invitation(token);
  if (identity && ownsWallet(identity, d.seller)) return { ok: true };
  await run(
    "INSERT INTO invite_views(deal,opened) VALUES(?,?) ON CONFLICT(deal) DO NOTHING",
    d.id, now(),
  );
  return { ok: true };
}

export async function pilotFunnel() {
  return one(
    `SELECT COUNT(*) AS opened,
       COALESCE(SUM(CASE WHEN EXISTS(SELECT 1 FROM acceptances a WHERE a.deal=d.id)
         THEN 1 ELSE 0 END),0) AS reserved,
       COALESCE(SUM(CASE WHEN EXISTS(SELECT 1 FROM intents i WHERE i.deal=d.id AND i.action='fund' AND i.signed IS NOT NULL)
         THEN 1 ELSE 0 END),0) AS signed,
       COALESCE(SUM(CASE WHEN d.revision>0 THEN 1 ELSE 0 END),0) AS confirmed,
       COALESCE(SUM(CASE WHEN d.revision=0 AND EXISTS(
         SELECT 1 FROM intents i WHERE i.deal=d.id AND i.action='fund' AND i.status IN ('Expired','Failed')
       ) THEN 1 ELSE 0 END),0) AS interrupted
     FROM deals d JOIN invite_views v ON v.deal=d.id WHERE v.opened>=?`,
    now() - 30 * 86400,
  );
}

async function buildIndicativeFx(d, includeVndQuoted = false) {
  if (d.escrowAsset !== "USDC") return null;
  if (d.pricingMode === "VND_QUOTED" && !includeVndQuoted) return null;
  const snap = await fetchFxSnapshot().catch(() => null);
  if (!snap) return null;
  if (d.pricingMode === "VND_QUOTED") {
    const math = d.quotedVnd
      ? computeVndQuoteMath({
          priceVnd: d.quotedVnd,
          fxRateNum: snap.fxRateNum,
          fxRateDen: snap.fxRateDen,
          spreadBps: snap.spreadBps,
        })
      : null;
    return {
      vndPerUsdc: snap.fxRateDisplay,
      indicativeVnd: d.quotedVnd ?? null,
      indicativeUsdcMinor: math?.roundedUsdcMinor ?? null,
      source: snap.sources.map((s) => s.name).join("+"),
      fetchedAt: snap.fetchedAt,
    };
  }
  return {
    vndPerUsdc: snap.fxRateDisplay,
    indicativeVnd: computeIndicativeVnd(d.amountMinor, snap),
    source: snap.sources.map((s) => s.name).join("+"),
    fetchedAt: snap.fetchedAt,
  };
}

export async function preview(token) {
  const d = await invitation(token);
  const [sellerRow, indicativeFx] = await Promise.all([
    one(
      `SELECT COALESCE(a.name,u.name) AS name FROM users u
       LEFT JOIN account_wallets w ON w.address=u.address
       LEFT JOIN accounts a ON a.id=w.account_id WHERE u.address=?`,
      d.seller,
    ),
    buildIndicativeFx(d, true),
  ]);
  return {
    id: d.id,
    sellerName: sellerRow.name,
    title: d.terms.title,
    ship_window: d.terms.ship_window,
    return_window: d.terms.return_window,
    quantity: d.terms.quantity,
    amount: d.terms.amount,
    amountMinor: d.amountMinor,
    amountVnd: d.quotedVnd,
    asset: d.escrowAsset,
    escrowAsset: d.escrowAsset,
    escrowIssuer: d.escrowIssuer,
    tokenContract: d.tokenContract,
    contractId: d.terms.contractId ?? d.contract ?? null,
    decimals: 7,
    pricingMode: d.pricingMode,
    displayCurrency: "VND",
    network: networkName(),
    inspection: d.terms.inspection,
    fee: d.terms.fee,
    commitments: d.terms.commitments,
    returnTerms: d.terms.returnTerms,
    version: d.version,
    hash: d.hash,
    activeQuote: d.activeQuote,
    indicativeFx,
  };
}

export async function offeredTerms(user, token) {
  const d = await invitation(token);
  await requireInviteRecipient(user, d, token);
  const allWalletsDisabled =
    Boolean(user.accountId) &&
    Array.isArray(user.wallets) &&
    user.wallets.length > 0 &&
    Array.isArray(user.disabledWallets) &&
    user.wallets.every((w) => user.disabledWallets.includes(w));
  const reservedWalletDisabled =
    Boolean(user.accountId) &&
    Boolean(d.buyer) &&
    d.reserved_until > now() &&
    ownsWallet(user, d.buyer) &&
    Boolean(user.disabledWallets?.includes(d.buyer));
  insist(
    !user.disabled && !allWalletsDisabled && !reservedWalletDisabled,
    403,
    "Tài khoản bị hạn chế",
  );
  insist(
    !d.buyer ||
      ownsWallet(user, d.buyer) ||
      ownsWallet(user, d.seller) ||
      d.reserved_until <= now(),
    409,
    "Đã có người giữ chỗ",
  );
  return {
    ...(await preview(token)),
    ...d.terms,
    productFiles: await all(
      "SELECT id,name,type,hash,at FROM evidence WHERE deal=? AND actor=? AND purpose='product' ORDER BY at,id",
      d.id, d.seller,
    ),
    sellerCompletedDeals: Number((await one(
      "SELECT count(*) AS n FROM deals WHERE seller=? AND phase IN ('Released','Split') AND revision>0",
      d.seller,
    )).n),
    ownOffer: ownsWallet(user, d.seller),
    buyerWallet: ownsWallet(user, d.buyer) && d.reserved_until > now() ? d.buyer : null,
  };
}

export async function accept(user, token, b) {
  insist(!user.disabled, 403, "Tài khoản bị hạn chế");
  return atomic(async () => {
    await ensureTradingAllowed(user);
    const d = await invitation(token);
    await requireInviteRecipient(user, d, token);
    insist(
      !ownsWallet(user, d.seller),
      403,
      "Người bán không thể tham gia mua cùng giao dịch",
    );
    insist(
      b.version === d.version && b.hash === d.hash,
      409,
      "Điều khoản đã thay đổi",
    );
    // Reserved means no funding authorization has ever been returned for this reservation.
    const expired = d.reserved_until <= now();
    insist(
      !d.buyer || expired || d.buyer === user.address,
      409,
      "Đã có người giữ chỗ",
    );
    if (d.buyer !== user.address || expired) {
      await run(
        "UPDATE quotes SET status='Superseded' WHERE deal=? AND status='Active'",
        d.id,
      );
      await run(
        "UPDATE deals SET buyer=?,reserved_until=?,phase='Reserved',quote_id=NULL,amount_minor=? WHERE id=?",
        user.address,
        now() + d.terms.reserve,
        d.pricingMode === "VND_QUOTED" ? null : d.terms.amount,
        d.id,
      );
      await run(
        "INSERT INTO acceptances(deal,version,buyer,accepted) VALUES(?,?,?,?)",
        d.id,
        d.version,
        user.address,
        now(),
      );
      await log(d.id, user.address, "Accepted", {
        version: d.version,
        hash: d.hash,
      });
    }
    return deal(d.id);
  });
}

export async function requestTermsChange(user, token, b) {
  const content = string(b.content, 1500);
  return atomic(async () => {
    const terms = await offeredTerms(user, token);
    insist(!terms.ownOffer, 403, "Người bán có thể sửa điều khoản trong giao dịch của mình");
    insist(b.version === terms.version, 409, "Điều khoản đã thay đổi. Hãy tải lại lời mời.");
    const actor = user.accountId ?? user.address;
    const previous = await one(
      `SELECT 1 FROM events WHERE deal=? AND actor=? AND kind='TermsChangeRequested'
       AND ${jsonText("body", "version")}=?`,
      terms.id, actor, String(terms.version),
    );
    insist(!previous, 409, "Bạn đã gửi yêu cầu cho phiên bản điều khoản này");
    await log(terms.id, actor, "TermsChangeRequested", { content, version: terms.version }, "seller");
    return { ok: true };
  });
}

export async function createQuote(user, id) {
  insist(!user.disabled, 403, "Tài khoản bị hạn chế");
  const initial = await deal(id);
  access(user, initial);
  insist(initial.buyer === user.address, 403, "Cần người mua đang giữ chỗ");
  insist(
    initial.pricingMode === "VND_QUOTED",
    409,
    "Giao dịch này không dùng chế độ khóa tỷ giá VND",
    "NOT_VND_QUOTED",
  );
  insist(
    initial.phase === "Reserved",
    409,
    "Giao dịch đang xử lý hoặc không ở trạng thái giữ chỗ",
    initial.phase === "Processing" ? "PENDING_TX_IN_FLIGHT" : "INVALID_PHASE",
  );
  insist(
    initial.reserved_until > now() + 30,
    409,
    "Thời gian giữ chỗ đã hết hoặc sắp hết hạn, vui lòng giữ chỗ lại",
    "RESERVATION_EXPIRED",
  );
  const pendingIntent = await one(
    "SELECT hash FROM intents WHERE deal=? AND action='fund' AND status IN ('Prepared','Submitted','RecoveryRequired') LIMIT 1",
    id,
  );
  insist(
    !pendingIntent,
    409,
    "Đang có lệnh ký quỹ chờ đối soát, chưa thể lấy tỷ giá mới",
    "PENDING_TX_IN_FLIGHT",
  );

  const snapshot = await fetchFxSnapshot();
  const cfg = fxConfig();
  const math = computeVndQuoteMath({
    priceVnd: initial.quotedVnd,
    fxRateNum: snapshot.fxRateNum,
    fxRateDen: snapshot.fxRateDen,
    spreadBps: snapshot.spreadBps,
  });

  return atomic(async () => {
    const d = await deal(id);
    insist(d.buyer === user.address, 403, "Cần người mua đang giữ chỗ");
    insist(
      d.phase === "Reserved",
      409,
      "Giao dịch đang xử lý hoặc không ở trạng thái giữ chỗ",
      d.phase === "Processing" ? "PENDING_TX_IN_FLIGHT" : "INVALID_PHASE",
    );
    insist(
      d.reserved_until > now() + 30,
      409,
      "Thời gian giữ chỗ đã hết hoặc sắp hết hạn, vui lòng giữ chỗ lại",
      "RESERVATION_EXPIRED",
    );
    const racedIntent = await one(
      "SELECT hash FROM intents WHERE deal=? AND action='fund' AND status IN ('Prepared','Submitted','RecoveryRequired') LIMIT 1",
      id,
    );
    insist(
      !racedIntent,
      409,
      "Đang có lệnh ký quỹ chờ đối soát, chưa thể lấy tỷ giá mới",
      "PENDING_TX_IN_FLIGHT",
    );

    const tNow = now();
    const expiresAt = Math.min(d.reserved_until, tNow + cfg.quoteTtlSeconds);
    const quoteId = secret();
    const bindingHash = computeQuoteBindingHash({
      termsHash: d.hash,
      quoteId,
      escrowAsset: d.escrowAsset,
      escrowIssuer: d.escrowIssuer,
      tokenContract: d.tokenContract,
      pricingMode: d.pricingMode,
      priceVnd: d.quotedVnd,
      roundedUsdcMinor: math.roundedUsdcMinor,
      expiresAt,
    });
    const row = {
      id: quoteId,
      deal: d.id,
      terms_version: d.version,
      terms_hash: d.hash,
      binding_hash: bindingHash,
      price_vnd: String(d.quotedVnd),
      fx_rate_num: snapshot.fxRateNum,
      fx_rate_den: snapshot.fxRateDen,
      spread_bps: snapshot.spreadBps,
      raw_usdc_minor: math.rawUsdcMinor,
      rounded_usdc_minor: math.roundedUsdcMinor,
      rounding_mode: math.roundingMode,
      sources_json: JSON.stringify(snapshot.sources),
      fetched_at: snapshot.fetchedAt,
      expires_at: expiresAt,
      status: "Active",
      created: tNow,
    };
    const hmac = signQuoteHmac(row);

    await run(
      "UPDATE quotes SET status='Superseded' WHERE deal=? AND status='Active'",
      d.id,
    );
    await run(
      `INSERT INTO quotes(
        id,deal,terms_version,terms_hash,binding_hash,price_vnd,
        fx_rate_num,fx_rate_den,spread_bps,raw_usdc_minor,rounded_usdc_minor,
        rounding_mode,sources_json,fetched_at,expires_at,status,hmac,created
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      row.id,
      row.deal,
      row.terms_version,
      row.terms_hash,
      row.binding_hash,
      row.price_vnd,
      row.fx_rate_num,
      row.fx_rate_den,
      row.spread_bps,
      row.raw_usdc_minor,
      row.rounded_usdc_minor,
      row.rounding_mode,
      row.sources_json,
      row.fetched_at,
      row.expires_at,
      row.status,
      hmac,
      row.created,
    );
    await run(
      "UPDATE deals SET quote_id=?,amount_minor=? WHERE id=?",
      row.id,
      row.rounded_usdc_minor,
      d.id,
    );
    await log(d.id, user.address, "QuoteCreated", {
      quoteId: row.id,
      roundedUsdcMinor: row.rounded_usdc_minor,
      priceVnd: row.price_vnd,
      expiresAt: row.expires_at,
    });
    return formatQuoteRow({ ...row, hmac });
  });
}

export async function edit(user, id, action, b) {
  insist(!user.disabled, 403, "Tài khoản bị hạn chế");
  const policy = action === "terms" ? await currentPolicy() : null;
  const spec = action === "terms" ? await resolveTermsSpec(b, policy) : null;
  return atomic(async () => {
    const d = await deal(id);
    insist(
      ["AwaitingBuyer", "Reserved"].includes(d.phase),
      409,
      "Điều khoản hoặc thanh toán đã khóa",
    );
    if (action === "leave") {
      insist(d.buyer === user.address, 403, "Cần người mua");
      await run(
        "UPDATE quotes SET status='Superseded' WHERE deal=? AND status='Active'",
        id,
      );
      await run(
        "UPDATE deals SET buyer=NULL,reserved_until=NULL,quote_id=NULL,amount_minor=?,phase='AwaitingBuyer' WHERE id=?",
        d.pricingMode === "VND_QUOTED" ? null : d.terms.amount,
        id,
      );
    } else {
      seller(user, d);
      if (action === "cancel") {
        await run(
          "UPDATE quotes SET status='Superseded' WHERE deal=? AND status='Active'",
          id,
        );
        await run(
          "UPDATE deals SET invite=NULL,invite_token=NULL,quote_id=NULL,phase='Cancelled' WHERE id=?",
          id,
        );
      } else if (action === "invite") {
        const token = secret();
        const normalizedTargetEmail = b.targetEmail ? emailAddress(b.targetEmail) : null;
        const target = normalizedTargetEmail ? digest(normalizedTargetEmail) : null;
        await run(
          "UPDATE quotes SET status='Superseded' WHERE deal=? AND status='Active'",
          id,
        );
        await run(
          "UPDATE deals SET invite=?,invite_token=?,invite_email_hash=?,invite_until=?,buyer=NULL,reserved_until=NULL,quote_id=NULL,amount_minor=?,phase='AwaitingBuyer' WHERE id=?",
          digest(token),
          token,
          target,
          now() + d.terms.invite,
          d.pricingMode === "VND_QUOTED" ? null : d.terms.amount,
          id,
        );
        await log(id, user.address, "InviteRotated", { restricted: Boolean(target) });
        if (normalizedTargetEmail) {
          await sendDealInvitationNotification({
            dealId: id,
            sellerAddress: user.address,
            targetEmail: normalizedTargetEmail,
            token,
          });
        }
        return { invitation: token };
      } else {
        insist(b.version === d.version, 409, "Phiên bản cũ");
        await run(
          "UPDATE quotes SET status='Superseded' WHERE deal=? AND status='Active'",
          id,
        );
        await storeTerms(id, d.version + 1, spec.t);
        await run(
          `UPDATE deals SET version=version+1,buyer=NULL,reserved_until=NULL,quote_id=NULL,
            escrow_asset=?,escrow_issuer=?,token_contract=?,pricing_mode=?,amount_minor=?,quoted_vnd=?,
            phase='AwaitingBuyer' WHERE id=?`,
          spec.cfg.assetCode,
          spec.cfg.issuer,
          spec.cfg.tokenContractId,
          spec.t.pricingMode,
          spec.t.pricingMode === "VND_QUOTED" ? null : spec.t.amount,
          spec.t.amountVnd,
          id,
        );
      }
    }
    await log(id, user.address, action, { version: d.version });
    return { id, phase: (await deal(id)).phase };
  });
}

export async function list(user, role, phase, query = new URLSearchParams()) {
  const columns = role === "buying" ? ["buyer"] : role === "selling" ? ["seller"] : ["buyer", "seller"];
  const { where, args } = walletScope(user, ...columns);
  const since = integer(
    Number(query.get("from") ?? 0),
    0,
    Number.MAX_SAFE_INTEGER,
  );
  const until = integer(
    Number(query.get("to") ?? Number.MAX_SAFE_INTEGER),
    since,
    Number.MAX_SAFE_INTEGER,
  );
  const limit = integer(Number(query.get("limit") ?? 100), 1, 200);
  const offset = integer(
    Number(query.get("offset") ?? 0),
    0,
    Number.MAX_SAFE_INTEGER,
  );
  const id = query.get("id") || "";
  const casesOnly = query.get("cases") === "1";
  // Keep settled cases discoverable, including revisions recovered after a missed poll.
  const caseFilter = casesOnly
    ? ` AND (
    phase IN (?,?,?,?) OR EXISTS (
      SELECT 1 FROM chain_receipts r WHERE r.deal=deals.id AND r.phase IN (?,?,?,?)
    ) OR EXISTS (
      SELECT 1 FROM events e WHERE e.deal=deals.id AND e.kind='EscrowConfirmed'
      AND ${jsonText("e.body", "phase")} IN (?,?,?,?)
    ))`
    : "";
  const rows = await all(
    "SELECT id FROM deals WHERE " +
      where +
      caseFilter +
      " AND (?='' OR phase=?) AND created BETWEEN ? AND ? AND (?='' OR id=?) ORDER BY created DESC,id LIMIT ? OFFSET ?",
    ...args,
    ...(casesOnly ? [...casePhases, ...casePhases, ...casePhases] : []),
    phase,
    phase,
    since,
    until,
    id,
    id,
    limit,
    offset,
  );
  return Promise.all(rows.map((row) => deal(row.id)));
}

export function financial(d) {
  const funded = d.revision > 0,
    settled = ["Released", "Refunded", "Split"].includes(d.phase);
  const total = BigInt(
      d.funded_amount_minor ||
        d.fundedAmountMinor ||
        d.amount_minor ||
        d.amountMinor ||
        d.terms.amount ||
        "0",
    ),
    share = BigInt(d.buyer_share || "0");
  const asset = d.escrowAsset || d.escrow_asset || d.terms.asset || "XLM";
  const issuer = d.escrowIssuer ?? d.escrow_issuer ?? d.terms.escrowIssuer ?? null;
  const locked = funded && !settled ? total.toString() : "0";
  const expectedSeller = funded && !settled ? (total - share).toString() : "0";
  const payoutVerified = settled && d.payout_checked_ledger != null;
  const buyerUnclaimedMinor = payoutVerified ? d.buyer_unclaimed_minor : null;
  const sellerUnclaimedMinor = payoutVerified ? d.seller_unclaimed_minor : null;
  const paidBuyer = payoutVerified ? (share - BigInt(buyerUnclaimedMinor)).toString() : "0";
  const paidSeller = payoutVerified ? (total - share - BigInt(sellerUnclaimedMinor)).toString() : "0";
  return {
    asset,
    issuer,
    decimals: 7,
    network: networkName(),
    payment: funded
      ? "Funded"
      : d.phase === "Processing"
        ? "Processing"
        : "Unpaid",
    lockedMinor: locked,
    expectedSellerMinor: expectedSeller,
    paidBuyerMinor: paidBuyer,
    paidSellerMinor: paidSeller,
    allocatedBuyerMinor: settled ? share.toString() : "0",
    allocatedSellerMinor: settled ? (total - share).toString() : "0",
    buyerUnclaimedMinor,
    sellerUnclaimedMinor,
    payoutCheckedLedger: d.payout_checked_ledger ?? null,
    lockedStroops: locked,
    expectedSellerStroops: expectedSeller,
    paidBuyerStroops: paidBuyer,
    paidSellerStroops: paidSeller,
  };
}

export async function dashboard(identity) {
  const user = typeof identity === "string" ? { address: identity } : identity;
  const { where, args } = walletScope(user, "d.seller", "d.buyer");
  const rows = await all(
    `SELECT d.buyer,d.seller,d.phase,d.revision,d.buyer_share,d.escrow_asset,d.escrow_issuer,
      d.amount_minor,d.funded_amount_minor,t.body
     FROM deals d JOIN terms t ON t.deal=d.id AND t.version=d.version
     WHERE ${where}`,
    ...args,
  );
  let active = 0,
    disputes = 0,
    buying = 0,
    selling = 0;
  const buckets = new Map();
  const getBucket = (asset, issuer) => {
    const key = asset === "XLM" ? "XLM" : `${asset}:${issuer || ""}`;
    if (!buckets.has(key)) {
      buckets.set(key, {
        key,
        asset,
        issuer: issuer ?? null,
        decimals: 7,
        locked: 0n,
        expected: 0n,
      });
    }
    return buckets.get(key);
  };

  for (const row of rows) {
    const parsedTerms = JSON.parse(row.body);
    const f = financial({ ...row, terms: parsedTerms });
    const b = getBucket(f.asset, f.issuer);
    if (!final(row.phase)) active++;
    if (casePhases.includes(row.phase)) disputes++;
    if (ownsWallet(user, row.seller)) {
      selling++;
      b.expected += BigInt(f.expectedSellerMinor);
    }
    if (ownsWallet(user, row.buyer)) {
      buying++;
      b.locked += BigInt(f.lockedMinor);
    }
  }

  const totalsByAsset = {};
  for (const b of buckets.values()) {
    const prev = totalsByAsset[b.asset];
    totalsByAsset[b.asset] = prev
      ? {
          asset: b.asset,
          issuer: prev.issuer === b.issuer ? b.issuer : null,
          decimals: 7,
          buyerLockedMinor: (
            BigInt(prev.buyerLockedMinor) + b.locked
          ).toString(),
          sellerExpectedMinor: (
            BigInt(prev.sellerExpectedMinor) + b.expected
          ).toString(),
        }
      : {
          asset: b.asset,
          issuer: b.issuer,
          decimals: 7,
          buyerLockedMinor: String(b.locked),
          sellerExpectedMinor: String(b.expected),
        };
  }

  const xlmBucket = totalsByAsset.XLM;
  const singleFallback =
    !xlmBucket && Object.keys(totalsByAsset).length === 1
      ? Object.values(totalsByAsset)[0]
      : null;

  return {
    active,
    disputes,
    buying,
    selling,
    buyerLockedStroops: xlmBucket?.buyerLockedMinor ?? "0",
    sellerExpectedStroops: xlmBucket?.sellerExpectedMinor ?? "0",
    primaryAsset: xlmBucket ? "XLM" : singleFallback?.asset ?? "USDC",
    totalsByAsset,
  };
}

export async function lockedEscrowTotals() {
  const rows = await all(
    `SELECT d.escrow_asset AS asset,d.escrow_issuer AS issuer,
       COALESCE(d.funded_amount_minor,d.amount_minor,${jsonText("t.body", "amount")}) AS minor
       FROM deals d JOIN terms t ON t.deal=d.id AND t.version=d.version
       WHERE d.revision>0 AND d.phase NOT IN ('Released','Refunded','Split','Cancelled')`,
  );
  const totals = new Map();
  for (const { asset, issuer, minor } of rows) {
    const key = JSON.stringify([asset, issuer]);
    const current = totals.get(key) ?? { asset, issuer, amount: 0n };
    current.amount += BigInt(minor ?? "0");
    totals.set(key, current);
  }
  return [...totals.values()].map(({ asset, issuer, amount }) => ({ asset, issuer, amountMinor: amount.toString() }));
}

export async function transactionReport(user, query) {
  const to = integer(Number(query.get("to") ?? now()), 0, Number.MAX_SAFE_INTEGER);
  const from = integer(Number(query.get("from") ?? Math.max(0, to - 30 * 86400)), 0, to);
  const scope = user ? walletScope(user, "d.seller") : { where: "1=1", args: [] };
  const cases = ["Disputed", "ReturnDisputed", "ReturnRequired", "ReturnInspect"];
  const rows = await all(
    `SELECT d.phase,d.revision,d.buyer_share,d.escrow_asset,d.escrow_issuer,d.amount_minor,
       d.funded_amount_minor,d.payout_checked_ledger,d.buyer_unclaimed_minor,d.seller_unclaimed_minor,t.body,
       (SELECT min(r.at) FROM chain_receipts r WHERE r.deal=d.id AND r.phase='Funded') AS funded_at,
       (SELECT min(r.at) FROM chain_receipts r WHERE r.deal=d.id AND r.phase IN ('Released','Refunded','Split')) AS settled_at,
       CASE WHEN d.phase IN (?,?,?,?) OR EXISTS (
         SELECT 1 FROM chain_receipts r WHERE r.deal=d.id AND r.phase IN (?,?,?,?)
       ) OR EXISTS (
         SELECT 1 FROM events e WHERE e.deal=d.id AND e.kind='EscrowConfirmed'
         AND ${jsonText("e.body", "phase")} IN (?,?,?,?)
       ) THEN 1 ELSE 0 END AS had_case
     FROM deals d JOIN terms t ON t.deal=d.id AND t.version=d.version
     WHERE ${scope.where} AND d.created BETWEEN ? AND ?`,
    ...cases, ...cases, ...cases, ...scope.args, from, to,
  );
  let funded = 0;
  let completed = 0;
  let cancelled = 0;
  let disputed = 0;
  let unverifiedPayouts = 0;
  let durationSamples = 0;
  let durationSum = 0;
  const assets = new Map();
  for (const row of rows) {
    if (row.phase === "Cancelled") cancelled++;
    if (row.revision === 0) continue;
    funded++;
    disputed += Number(row.had_case);
    const financials = financial({ ...row, terms: JSON.parse(row.body) });
    const { asset, issuer } = financials;
    const key = JSON.stringify([asset, issuer]);
    const amounts = assets.get(key) ?? { asset, issuer, locked: 0n, received: 0n, unclaimed: 0n };
    amounts.locked += BigInt(financials.lockedMinor);
    amounts.received += BigInt(financials.paidSellerMinor);
    amounts.unclaimed += BigInt(financials.sellerUnclaimedMinor ?? "0");
    assets.set(key, amounts);
    if (!final(row.phase)) continue;
    completed++;
    if (financials.payoutCheckedLedger == null) unverifiedPayouts++;
    if (row.funded_at != null && row.settled_at != null && row.settled_at >= row.funded_at) {
      durationSum += Number(row.settled_at) - Number(row.funded_at);
      durationSamples++;
    }
  }
  return {
    from, to, total: rows.length, funded, completed, cancelled, disputed, unverifiedPayouts,
    averageSettlementSeconds: durationSamples ? Math.round(durationSum / durationSamples) : null,
    durationSamples,
    assets: [...assets.values()].map(({ asset, issuer, locked, received, unclaimed }) => ({
      asset, issuer, lockedMinor: String(locked), receivedMinor: String(received), unclaimedMinor: String(unclaimed),
    })),
  };
}

export async function details(user, id) {
  const d = await deal(id);
  access(user, d);
  const staff =
    !user.disabled &&
    (canAdmin(user) || (user.resolver && d.assigned === user.address));
  const participant = ownsWallet(user, d.buyer) || ownsWallet(user, d.seller);
  const [
    receipts,
    ledgerReceipts,
    history,
    termsHistory,
    acceptances,
    shipments,
    evidence,
    returnDelivery,
    juryRow,
  ] = await Promise.all([
    all(
      "SELECT hash,action,status,created FROM intents WHERE deal=? ORDER BY created",
      id,
    ),
    all(
      "SELECT revision,phase,hash,ledger,at FROM chain_receipts WHERE deal=? ORDER BY revision",
      id,
    ),
    all(
      "SELECT * FROM events WHERE deal=? AND (scope='parties' OR ?=1 OR (scope='seller' AND ?=1)) ORDER BY id",
      id,
      Number(staff),
      Number(ownsWallet(user, d.seller)),
    ),
    all("SELECT version,hash,body FROM terms WHERE deal=? ORDER BY version", id),
    all(
      "SELECT version,buyer,accepted FROM acceptances WHERE deal=? ORDER BY id",
      id,
    ),
    all(
      "SELECT leg,tracking,status,last_at,provider FROM shipments WHERE deal=?",
      id,
    ),
    all(
      "SELECT id,actor,name,type,hash,at FROM evidence WHERE deal=?",
      id,
    ),
    participant ? one("SELECT return_delivery FROM deals WHERE id=?", id) : null,
    one(
      `SELECT id, status, voting_deadline, winner_side, buyer_votes, seller_votes,
              settlement_action, settlement_status, settlement_payload, resolved_at
       FROM jury_cases WHERE deal_id=? AND deal_revision=?`,
      id,
      Number(d.revision),
    ),
  ]);
  const indicativeFx = await buildIndicativeFx(d, false);
  const juryResolved = juryRow?.status === "Resolved";
  return {
    ...d,
    financial: financial(d),
    indicativeFx,
    receipts,
    ledgerReceipts,
    history,
    termsHistory,
    acceptances,
    shipments,
    evidence,
    returnDelivery: returnDelivery?.return_delivery ? JSON.parse(returnDelivery.return_delivery) : null,
    juryCase: juryRow
      ? {
          caseId: juryRow.id,
          status: juryRow.status,
          votingDeadline: Number(juryRow.voting_deadline),
          winnerSide: juryResolved ? juryRow.winner_side : null,
          buyerVotes: juryResolved ? Number(juryRow.buyer_votes) : null,
          sellerVotes: juryResolved ? Number(juryRow.seller_votes) : null,
          settlementAction: juryResolved ? juryRow.settlement_action : null,
          settlementStatus: juryResolved ? juryRow.settlement_status : null,
          settlementPayload: juryResolved ? juryRow.settlement_payload : null,
          resolvedAt: juryResolved && juryRow.resolved_at != null ? Number(juryRow.resolved_at) : null,
        }
      : null,
  };
}

export async function setReturnDelivery(user, id, b) {
  return atomic(async () => {
    const d = await deal(id);
    seller(user, d);
    insist(!user.disabled, 403, "Tài khoản bị hạn chế");
    insist(d.phase === "ReturnRequired" && now() < d.deadline, 409, "Đã hết thời hạn cung cấp địa chỉ hoàn hàng");
    insist(!(await one("SELECT 1 FROM shipments WHERE deal=? AND leg='return'", id)),
      409, "Vận đơn hoàn đã được khai báo. Hãy liên hệ VPay để xử lý thay đổi.");
    const delivery = {
      recipient: string(b.recipient, 100),
      address: string(b.address, 300),
      phone: string(b.phone, 30),
    };
    const digits = delivery.phone.replace(/\D/g, "");
    insist(/^\+?[\d .()-]+$/.test(delivery.phone) && digits.length >= 8 && digits.length <= 15,
      400, "Số điện thoại nhận hàng không hợp lệ");
    await run("UPDATE deals SET return_delivery=? WHERE id=?", JSON.stringify(delivery), id);
    await log(id, user.address, "ReturnDeliveryUpdated");
    return { ok: true };
  });
}

export async function file(user, id, b) {
  insist(!user.disabled, 403, "Tài khoản bị hạn chế");
  const d = await deal(id);
  access(user, d);
  insist(
    (d.seller === user.address ||
      (d.buyer === user.address && d.revision > 0)) &&
      !final(d.phase),
    403,
    "Chỉ các bên được nộp chứng cứ",
  );
  const bytes = Buffer.from(string(b.base64, 7000000), "base64"),
    name = string(b.name, 120);
  const purpose = b.purpose ?? "evidence";
  insist(["evidence", "product"].includes(purpose), 400, "Mục đích của tệp không hợp lệ");
  const formats = {
    "image/png": "89504e470d0a1a0a",
    "image/jpeg": "ffd8ff",
    "application/pdf": "255044462d",
    "video/webm": "1a45dfa3",
  };
  insist(
    Object.hasOwn(formats, b.type) &&
      bytes.length <= 5 * 1024 * 1024 &&
      bytes.toString("hex", 0, 8).startsWith(formats[b.type]),
    415,
    "Định dạng tệp không được hỗ trợ",
  );
  const eid = randomUUID(),
    hash = digest(bytes);
  return atomic(async () => {
    if (purpose === "product") {
      const current = await deal(id);
      seller(user, current);
      insist(current.revision === 0 && ["AwaitingBuyer", "Reserved"].includes(current.phase),
        409, "Chỉ thêm được tệp giới thiệu sản phẩm trước ký quỹ");
    }
    insist(
      (
        await one(
          "SELECT count(*) AS n FROM evidence WHERE deal=? AND actor=?",
          id,
          user.address,
        )
      ).n < 32,
      429,
      "Đã đạt giới hạn tệp",
    );
    await run(
      "INSERT INTO evidence(id,deal,actor,name,type,hash,data,at,purpose) VALUES(?,?,?,?,?,?,?,?,?)",
      eid,
      id,
      user.address,
      name,
      b.type,
      hash,
      bytes,
      now(),
      purpose,
    );
    await log(id, user.address, "EvidenceAdded", { id: eid, hash });
    return { id: eid, hash };
  });
}

export async function readFile(user, id, eid) {
  access(user, await deal(id));
  const f = await one("SELECT * FROM evidence WHERE id=? AND deal=?", eid, id);
  return evidenceResponse(f);
}

export async function readInviteProductFile(user, token, eid) {
  return atomic(async () => {
    const { id } = await offeredTerms(user, token);
    const f = await one(
      `SELECT e.* FROM evidence e JOIN deals d ON d.id=e.deal
       WHERE e.id=? AND e.deal=? AND e.actor=d.seller AND e.purpose='product'`,
      eid, id,
    );
    return evidenceResponse(f);
  });
}

function evidenceResponse(f) {
  insist(f, 404, "Không tìm thấy tệp");
  insist(digest(f.data) === f.hash, 500, "Tệp sai mã kiểm tra");
  return new Response(f.data, {
    headers: {
      "Content-Type": f.type,
      "Content-Disposition":
        "attachment; filename*=UTF-8''" + encodeURIComponent(f.name),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function note(user, id, b) {
  insist(!user.disabled, 403, "Tài khoản bị hạn chế");
  const d = await deal(id);
  access(user, d);
  const kind = string(b.kind, 40),
    content = string(b.content);
  if (kind === "CancelResponse") {
    return atomic(async () => {
      const current = await deal(id);
      seller(user, current);
      insist(current.phase === "CancelPending", 409, "Giao dịch đang không chờ xác minh hủy");
      insist(typeof b.handover === "boolean", 400, "Cần chọn tình trạng bàn giao");
      let refundQueued = false;
      if (b.handover === false) {
        const handedOver = await one(
          "SELECT id FROM carrier_events WHERE deal=? AND leg='outbound' AND kind IN ('Accepted','InTransit','Delivered','Lost','Conflict','Failed')",
          id,
        );
        insist(
          !handedOver,
          409,
          "Đơn vị vận chuyển đã ghi nhận bàn giao, không thể xác nhận chưa bàn giao",
        );
        const relayConfigured = Boolean(process.env.VPAY_CARRIER_RELAY_URL?.trim());
        const relayShipment = relayConfigured
          ? await one(
              "SELECT 1 FROM shipments WHERE deal=? AND leg='outbound' AND provider='relay'",
              id,
            )
          : null;
        const relayBooking = relayConfigured
          ? await one(
              "SELECT 1 FROM carrier_booking_requests WHERE deal=? AND state IN ('PENDING','BOOKED','NEEDS_REVIEW')",
              id,
            )
          : null;
        if (!relayShipment && !relayBooking) {
          const eventId = `seller-nohandover:${id}:${current.revision}`;
          const at = Math.max(now() - 5, current.chain_since || 0);
          const hash = digest(
            JSON.stringify([
              eventId,
              id,
              "outbound",
              null,
              null,
              current.seller,
              current.buyer,
              "NoHandover",
              at,
            ]),
          );
          await run(
            `INSERT INTO carrier_events(id,deal,leg,kind,at,body_hash,provider)
             VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
            eventId,
            id,
            "outbound",
            "NoHandover",
            at,
            hash,
            "simulated",
          );
          await run("UPDATE deals SET next_check=0 WHERE id=?", id);
          refundQueued = true;
        }
      }
      await log(id, user.address, kind, {
        content,
        handover: b.handover,
        revision: current.revision,
        refundQueued,
      });
      return { ok: true, refundQueued };
    });
  }
  insist(
    ["Disputed", "ReturnDisputed", "ReturnRequired", "ReturnInspect"].includes(
      d.phase,
    ),
    409,
    "Chưa có hồ sơ đang xử lý",
  );
  if (
    [
      "InternalNote",
      "EvidenceRequest",
      "DraftDecision",
      "AcceptAssignment",
      "DeclineAssignment",
    ].includes(kind)
  ) {
    privileged(user, false);
    insist(d.assigned === user.address, 403, "Hồ sơ chưa được phân công");
  } else
    insist(
      kind === "Response" && [d.seller, d.buyer].includes(user.address),
      403,
      "Thiếu quyền phản hồi",
    );
  if (kind === "EvidenceRequest")
    insist(
      ["buyer", "seller"].includes(b.target),
      400,
      "Cần chọn bên cung cấp bằng chứng",
    );
  if (kind === "DeclineAssignment")
    await alert(d, "ResolverReassignmentRequired");
  const due =
    kind === "EvidenceRequest"
      ? integer(b.due, now() + 1, now() + 2592000)
      : null;
  await log(
    id,
    user.address,
    kind,
    {
      content,
      due,
      target: kind === "EvidenceRequest" ? b.target : null,
      revision: d.revision,
    },
    ["InternalNote", "DraftDecision", "DeclineAssignment"].includes(kind)
      ? "staff"
      : "parties",
  );
  return { ok: true };
}
