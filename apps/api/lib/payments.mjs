import {
  ApiError,
  amount,
  digest,
  insist,
  now,
  publicKey,
  string,
} from "./common.mjs";
import { ensureTradingAllowed, privileged } from "./accounts.mjs";
import { alert, all, atomic, jsonText, log, one, run } from "./db.mjs";
import { access, deal } from "./deals.mjs";
import { verifyQuoteHmac } from "./fx.mjs";
import { checkAcceptedProposal } from "./agreements.mjs";
import {
  fetchHorizonAccount,
  getContractRegistry,
  resolveContractConfig,
  stellar,
  usdcIssuer,
} from "./stellar.mjs";

const phases = [
  null,
  "Funded",
  "Shipped",
  "Inspecting",
  "Disputed",
  "ReturnRequired",
  "ReturnInspect",
  "ReturnDisputed",
  "Released",
  "Refunded",
  "Split",
  "CancelPending",
];

const DEFAULT_ESTIMATED_FEE_STROOPS = "1000000";
const CHANGE_TRUST_RESERVE_STROOPS = 5_000_000n;
const CHANGE_TRUST_FEE_STROOPS = 1_000n;

async function loadValidQuote(d, quoteId) {
  const q = await one("SELECT * FROM quotes WHERE id=? AND deal=?", quoteId, d.id);
  insist(
    q && verifyQuoteHmac(q),
    409,
    "Báo giá tỷ giá không hợp lệ",
    "QUOTE_REQUIRED",
  );
  insist(
    Number(q.terms_version) === d.version && q.terms_hash === d.hash,
    409,
    "Báo giá không khớp phiên bản điều khoản hiện tại",
    "QUOTE_EXPIRED",
  );
  insist(
    ["Active", "Locked"].includes(q.status) && Number(q.expires_at) > now(),
    409,
    "Báo giá tỷ giá đã hết hạn",
    "QUOTE_EXPIRED",
  );
  return q;
}

export async function preflightDeal(user, id) {
  const d = await deal(id);
  access(user, d);
  const issuer = d.escrowIssuer || usdcIssuer();
  const estimatedFeeStroops = DEFAULT_ESTIMATED_FEE_STROOPS;
  const reg = await getContractRegistry().catch(() => []);
  const escrowConfig =
    d.escrowAsset === "USDC" || reg.length > 0
      ? await resolveContractConfig(d.escrowAsset, d.contract || d.terms.contractId).catch(() => null)
      : null;

  const pendingFund = await one(
    "SELECT hash FROM intents WHERE deal=? AND action='fund' AND status IN ('Prepared','Submitted','RecoveryRequired') LIMIT 1",
    id,
  );

  let quoteError = null;
  let requiredAmountMinor = d.amountMinor;
  if (d.pricingMode === "VND_QUOTED") {
    if (!d.quoteId || !d.activeQuote) {
      quoteError = {
        code: "QUOTE_REQUIRED",
        msg: "Cần lấy báo giá tỷ giá VND/USDC trước khi nạp ký quỹ",
      };
    } else if (
      d.activeQuote.status === "Expired" ||
      d.activeQuote.expiresAt <= now() ||
      d.activeQuote.termsVersion !== d.version ||
      d.activeQuote.termsHash !== d.hash
    ) {
      quoteError = {
        code: "QUOTE_EXPIRED",
        msg: "Báo giá tỷ giá đã hết hạn, vui lòng lấy tỷ giá mới",
      };
    } else {
      requiredAmountMinor = d.activeQuote.roundedUsdcMinor;
    }
  }

  const [buyerAcct, sellerAcct] = await Promise.all([
    d.buyer ? fetchHorizonAccount(d.buyer, issuer) : Promise.resolve(null),
    fetchHorizonAccount(d.seller, issuer),
  ]);

  let errorCode = null;
  let message = "Ví và điều kiện ký quỹ đã sẵn sàng";

  if (pendingFund || d.phase === "Processing") {
    errorCode = "PENDING_TX_IN_FLIGHT";
    message = "Đang có giao dịch ký quỹ chờ xác nhận trên Stellar";
  } else if (!d.buyer) {
    errorCode = "BUYER_NOT_ASSIGNED";
    message = "Chưa có người mua giữ chỗ giao dịch này";
  } else if (d.reserved_until <= now()) {
    errorCode = "RESERVATION_EXPIRED";
    message = "Thời gian giữ chỗ đã hết hạn";
  } else if (quoteError) {
    errorCode = quoteError.code;
    message = quoteError.msg;
  } else if (
    (d.escrowAsset === "USDC" || reg.length > 0) &&
    (escrowConfig?.status !== "active" ||
      escrowConfig.assetCode !== d.escrowAsset ||
      (d.escrowAsset === "USDC" && escrowConfig.issuer !== issuer) ||
      (d.tokenContract && escrowConfig.tokenContractId !== d.tokenContract))
  ) {
    errorCode = "ESCROW_CONTRACT_UNAVAILABLE";
    message =
      d.escrowAsset === "USDC"
        ? "Hợp đồng USDC của giao dịch chưa sẵn sàng nhận ký quỹ"
        : "Hợp đồng ký quỹ của giao dịch chưa sẵn sàng nhận ký quỹ mới";
  } else if (!buyerAcct?.exists) {
    errorCode = "ACCOUNT_NOT_FOUND_BUYER";
    message = "Ví người mua chưa được kích hoạt trên Stellar";
  } else if (!sellerAcct.exists) {
    errorCode = "ACCOUNT_NOT_FOUND_SELLER";
    message = "Ví người bán chưa được kích hoạt trên Stellar";
  } else if (d.escrowAsset === "USDC") {
    if (d.escrowIssuer && d.escrowIssuer !== usdcIssuer()) {
      errorCode = "ISSUER_MISMATCH";
      message = "Tài sản USDC của giao dịch không khớp nhà phát hành đã cấu hình";
    } else if (!buyerAcct.usdcTrustline.exists) {
      errorCode = "TRUSTLINE_MISSING_BUYER";
      message = "Ví người mua chưa kích hoạt trustline USDC";
    } else if (!buyerAcct.usdcTrustline.authorized) {
      errorCode = "TRUSTLINE_UNAUTHORIZED_BUYER";
      message = "Trustline USDC của người mua chưa được cấp quyền hoặc đang bị khóa";
    } else if (!sellerAcct.usdcTrustline.exists) {
      errorCode = "TRUSTLINE_MISSING_SELLER";
      message = "Người bán chưa kích hoạt trustline USDC nên chưa thể nhận thanh toán";
    } else if (!sellerAcct.usdcTrustline.authorized) {
      errorCode = "TRUSTLINE_UNAUTHORIZED_SELLER";
      message = "Trustline USDC của người bán chưa được cấp quyền";
    } else if (
      requiredAmountMinor &&
      BigInt(sellerAcct.usdcTrustline.receivingRoomMinor) <
        BigInt(requiredAmountMinor)
    ) {
      errorCode = "TRUSTLINE_LIMIT_SELLER";
      message = "Hạn mức nhận USDC trên trustline của người bán không đủ";
    } else if (
      requiredAmountMinor &&
      BigInt(buyerAcct.usdcTrustline.spendableMinor) < BigInt(requiredAmountMinor)
    ) {
      errorCode = "INSUFFICIENT_USDC";
      message = "Số dư USDC khả dụng trong ví người mua không đủ";
    } else if (
      BigInt(buyerAcct.spendableXlmStroops) < BigInt(estimatedFeeStroops)
    ) {
      errorCode = "INSUFFICIENT_XLM_RESERVE_OR_FEE";
      message = "Số dư XLM khả dụng không đủ để trả phí mạng Soroban";
    }
  } else {
    const needed =
      BigInt(requiredAmountMinor || "0") + BigInt(estimatedFeeStroops);
    if (BigInt(buyerAcct.spendableXlmStroops) < needed) {
      errorCode = "INSUFFICIENT_XLM_RESERVE_OR_FEE";
      message = "Số dư XLM khả dụng không đủ cho số tiền ký quỹ và phí mạng";
    }
  }

  const requiredXlmStroops =
    d.escrowAsset === "USDC"
      ? (
          BigInt(estimatedFeeStroops) +
          (buyerAcct?.usdcTrustline.exists
            ? 0n
            : CHANGE_TRUST_RESERVE_STROOPS + CHANGE_TRUST_FEE_STROOPS)
        ).toString()
      : (
          BigInt(requiredAmountMinor || "0") + BigInt(estimatedFeeStroops)
        ).toString();

  return {
    ok: errorCode === null,
    errorCode,
    message,
    asOfLedger: buyerAcct?.asOfLedger ?? sellerAcct.asOfLedger ?? null,
    escrowAsset: d.escrowAsset,
    escrowIssuer: d.escrowIssuer,
    tokenContract: d.tokenContract,
    contractId: d.contract || d.terms.contractId || escrowConfig?.contractId || "",
    pricingMode: d.pricingMode,
    requiredAmountMinor,
    quote: d.activeQuote,
    estimatedFeeStroops,
    changeTrustReserveStroops: CHANGE_TRUST_RESERVE_STROOPS.toString(),
    requiredXlmStroops,
    buyer: {
      address: d.buyer,
      exists: buyerAcct?.exists ?? false,
      hasTrustline: buyerAcct?.usdcTrustline.exists ?? false,
      trustlineAuthorized: buyerAcct?.usdcTrustline.authorized ?? false,
      usdcBalanceMinor: buyerAcct?.usdcTrustline.balanceMinor ?? "0",
      usdcSpendableMinor: buyerAcct?.usdcTrustline.spendableMinor ?? "0",
      xlmBalanceStroops: buyerAcct?.nativeBalanceStroops ?? "0",
      xlmMinReserveStroops: buyerAcct?.minReserveStroops ?? "0",
      xlmSpendableStroops: buyerAcct?.spendableXlmStroops ?? "0",
      wrongIssuerUsdcCount: buyerAcct?.wrongIssuerUsdcCount ?? 0,
    },
    seller: {
      address: d.seller,
      exists: sellerAcct.exists,
      hasTrustline: sellerAcct.usdcTrustline.exists,
      trustlineAuthorized: sellerAcct.usdcTrustline.authorized,
      usdcReceivingRoomMinor: sellerAcct.usdcTrustline.receivingRoomMinor,
    },
  };
}

async function checkCommand(user, d, action, b) {
  const actor = user.address,
    buyer = actor === d.buyer,
    seller = actor === d.seller;
  const phase = (...values) =>
    insist(values.includes(d.phase), 409, "Trạng thái giao dịch đã thay đổi");
  switch (action) {
    case "fund": {
      await ensureTradingAllowed(user);
      phase("Reserved", "Processing");
      insist(!user.disabled && buyer, 403, "Cần người mua đang giữ chỗ");
      insist(
        d.reserved_until > now() &&
          b.hash === d.hash &&
          b.version === d.version,
        409,
        "Giữ chỗ hoặc điều khoản không hợp lệ",
        d.reserved_until <= now() ? "RESERVATION_EXPIRED" : "TERMS_OR_QUOTE_STALE",
      );
      if (d.pricingMode === "VND_QUOTED") {
        const quoteId =
          typeof b.quoteId === "string" && b.quoteId ? b.quoteId : d.quoteId;
        insist(
          quoteId,
          409,
          "Cần lấy báo giá tỷ giá trước khi nạp ký quỹ",
          "QUOTE_REQUIRED",
        );
        insist(
          !d.quoteId || quoteId === d.quoteId,
          409,
          "Báo giá đã thay đổi, vui lòng cập nhật",
          "QUOTE_EXPIRED",
        );
        const q = await loadValidQuote(d, quoteId);
        return {
          quoteId: q.id,
          amountMinor: q.rounded_usdc_minor,
          termsHash: q.binding_hash,
          fundUntil: Math.min(d.reserved_until, Number(q.expires_at)),
        };
      }
      return {
        amountMinor: d.amountMinor || d.terms.amount,
        termsHash: d.hash,
        fundUntil: d.reserved_until,
      };
    }
    case "request_cancel":
      phase("Funded");
      insist(!user.disabled, 403, "Tài khoản bị hạn chế");
      insist(buyer, 403, "Cần người mua");
      return {};
    case "release":
      phase("Inspecting", "ReturnInspect");
      insist(!user.disabled, 403, "Tài khoản bị hạn chế");
      insist(
        d.phase === "Inspecting" ? buyer : seller,
        403,
        "Cần bên nhận kiện",
      );
      insist(
        b.confirm === true,
        400,
        "Cần xác nhận quyết toán không thể đảo ngược",
      );
      return { early: true };
    case "claim": {
      phase("Released", "Refunded", "Split");
      insist(buyer || seller, 403, "Chỉ bên nhận được ký nhận khoản tiền này");
      const balance = buyer ? d.buyer_unclaimed_minor : d.seller_unclaimed_minor;
      insist(balance != null && BigInt(balance) > 0n, 409, "Ví này chưa có khoản tiền đã xác minh đang chờ nhận");
      return { party: actor };
    }
    case "dispute": {
      phase(
        "Funded",
        "CancelPending",
        "Shipped",
        "Inspecting",
        "ReturnRequired",
        "ReturnInspect",
      );
      insist(!user.disabled, 403, "Tài khoản bị hạn chế");
      insist(buyer || seller, 403, "Cần bên tham gia");
      if (d.phase === "ReturnInspect")
        insist(seller, 403, "Cần người bán kiểm tra hàng hoàn");
      if (["Inspecting", "ReturnInspect"].includes(d.phase))
        insist(now() < d.deadline, 409, "Đã hết thời gian hậu kiểm");
      if (d.phase === "ReturnRequired")
        insist(now() >= d.deadline, 409, "Chưa hết thời hạn trả hàng");
      const data = {
        who: actor,
        reason: string(b.reason),
        request: string(b.request),
        revision: d.revision,
      };
      return { ...data, digest: digest(JSON.stringify([d.id, data])) };
    }
    case "assign": {
      privileged(user, true);
      phase("Disputed", "ReturnDisputed");
      publicKey(b.resolver);
      const target = await one("SELECT * FROM users WHERE address=?", b.resolver);
      insist(
        target?.resolver &&
          !target.disabled &&
          ![actor, d.buyer, d.seller].includes(b.resolver),
        409,
        "Người phân xử không hợp lệ",
      );
      return { resolver: b.resolver };
    }
    case "decide": {
      privileged(user, false);
      phase("Disputed", "ReturnDisputed");
      insist(d.assigned === actor, 403, "Cần người phân xử được phân công");
      insist(
        !(await one(
          `SELECT 1 FROM events WHERE deal=? AND actor=? AND kind='DeclineAssignment' AND ${jsonText("body", "revision")}=?`,
          d.id,
          actor,
          String(d.revision),
        )),
        409,
        "Hồ sơ đang chờ phân công lại",
      );
      const data = {
        rationale: string(b.rationale),
        buyerShare: amount(b.buyerShare, 0n),
        needsReturn: b.needsReturn,
        revision: b.revision,
      };
      const totalLocked = BigInt(
        d.fundedAmountMinor || d.amountMinor || d.terms.amount,
      );
      insist(
        typeof data.needsReturn === "boolean" &&
          b.revision === d.revision &&
          BigInt(data.buyerShare) <= totalLocked,
        409,
        "Phân bổ hoặc phiên bản không hợp lệ",
      );
      const feePayer = b.returnFeePayer ?? null;
      insist(feePayer === null || (data.needsReturn && ["buyer", "seller"].includes(feePayer)),
        400, "Bên chịu phí trả hàng không hợp lệ");
      if (feePayer) data.returnFeePayer = feePayer;
      if (b.proposalId != null) {
        await checkAcceptedProposal(d, b.proposalId, data.buyerShare, data.needsReturn, feePayer);
        data.proposalId = b.proposalId;
      }
      return { ...data, digest: digest(JSON.stringify([d.id, data])) };
    }
    default:
      insist(false, 400, "Thao tác không hợp lệ");
  }
}

async function existing(d, actor, action, data) {
  const pending = await one(
    "SELECT * FROM intents WHERE deal=? AND actor=? AND action=? AND revision=? AND version=? AND status IN ('Prepared','Submitted','RecoveryRequired') ORDER BY created DESC LIMIT 1",
    d.id,
    actor,
    action,
    d.revision,
    d.version,
  );
  if (pending)
    insist(
      pending.payload === JSON.stringify(data),
      409,
      "Đang chờ đối soát lệnh trước",
      "PENDING_TX_IN_FLIGHT",
    );
  return pending;
}

function view(intent, extra = {}) {
  let payloadObj = null;
  try {
    payloadObj = intent.payload ? JSON.parse(intent.payload) : null;
  } catch {}
  return {
    hash: intent.hash,
    xdr: intent.status === "Prepared" ? intent.xdr : undefined,
    status: intent.status,
    expires: intent.expires,
    ...(extra.feeStroops ? { feeStroops: extra.feeStroops } : {}),
    ...(payloadObj?.quoteId ? { quoteId: payloadObj.quoteId } : {}),
    ...(payloadObj?.fundUntil ? { quoteExpiresAt: payloadObj.fundUntil } : {}),
  };
}

async function build(d, actor, action, data, chain, validate, beforePrepare) {
  const prev = await existing(d, actor, action, data);
  if (prev) return view(prev);
  await beforePrepare?.();
  const tx = await chain.prepare(d, actor, action, data);
  return atomic(async () => {
    const current = await deal(d.id);
    insist(
      current.revision === d.revision &&
        current.version === d.version &&
        current.buyer === d.buyer &&
        current.phase === d.phase &&
        current.reserved_until === d.reserved_until &&
        current.quoteId === d.quoteId,
      409,
      "Giao dịch đã thay đổi",
    );
    await validate?.(current);
    const raced = await existing(d, actor, action, data);
    if (raced) return view(raced);
    const state = tx.signed ? "Submitted" : "Prepared";
    const payloadStr = JSON.stringify(data);
    await run(
      "INSERT INTO intents VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      tx.hash,
      d.id,
      actor,
      action,
      d.revision,
      d.version,
      tx.xdr,
      tx.signed,
      state,
      tx.expires,
      now(),
      payloadStr,
    );
    if (action === "fund") {
      await run(
        "UPDATE deals SET phase='Processing',contract=?,next_check=0,amount_minor=? WHERE id=?",
        chain.contractId,
        data.amountMinor ?? current.amountMinor ?? current.terms.amount,
        d.id,
      );
      if (data.quoteId) {
        await run(
          "UPDATE quotes SET status='Locked' WHERE id=? AND status='Active'",
          data.quoteId,
        );
      }
    }
    await log(d.id, actor, "IntentCreated", {
      hash: tx.hash,
      action,
      status: state,
    });
    return view(
      { ...tx, status: state, payload: payloadStr },
      { feeStroops: tx.feeStroops },
    );
  });
}

async function verifyClaimUsdcReadiness(d, actor, issuer) {
  const isBuyer = actor === d.buyer;
  const claimAmount = BigInt(
    (isBuyer ? d.buyer_unclaimed_minor : d.seller_unclaimed_minor) || "0",
  );
  const acct = await fetchHorizonAccount(actor, issuer);
  insist(
    acct.exists,
    409,
    isBuyer
      ? "Ví người mua chưa được kích hoạt trên Stellar"
      : "Ví người bán chưa được kích hoạt trên Stellar",
    isBuyer ? "ACCOUNT_NOT_FOUND_BUYER" : "ACCOUNT_NOT_FOUND_SELLER",
  );
  insist(
    acct.usdcTrustline.exists,
    409,
    isBuyer
      ? "Ví người mua chưa kích hoạt trustline USDC"
      : "Ví người bán chưa kích hoạt trustline USDC",
    isBuyer ? "TRUSTLINE_MISSING_BUYER" : "TRUSTLINE_MISSING_SELLER",
  );
  insist(
    acct.usdcTrustline.authorized,
    409,
    "Trustline USDC của ví nhận chưa được cấp quyền hoặc đang bị khóa",
    isBuyer ? "TRUSTLINE_UNAUTHORIZED_BUYER" : "TRUSTLINE_UNAUTHORIZED_SELLER",
  );
  insist(
    BigInt(acct.usdcTrustline.receivingRoomMinor) >= claimAmount,
    409,
    "Hạn mức nhận USDC trên trustline không đủ cho khoản tiền chờ nhận",
    isBuyer ? "TRUSTLINE_LIMIT_BUYER" : "TRUSTLINE_LIMIT_SELLER",
  );
  insist(
    BigInt(acct.spendableXlmStroops) >= BigInt(DEFAULT_ESTIMATED_FEE_STROOPS),
    409,
    "Số dư XLM khả dụng không đủ để trả phí mạng Soroban khi nhận tiền",
    "INSUFFICIENT_XLM_RESERVE_OR_FEE",
  );
}

export async function prepare(user, id, b, provider = stellar) {
  const d = await deal(id);
  access(user, d);
  const action = string(b.action, 32),
    data = await checkCommand(user, d, action, b),
    targetContract = d.contract || d.terms.contractId || null,
    chain = await provider(targetContract, d.escrowAsset);
  insist(
    !targetContract || targetContract === chain.contractId,
    503,
    "Sai contract đang đối soát",
  );
  if (action === "fund") {
    insist(
      chain.statusMode !== "legacy_read_only",
      409,
      "Hợp đồng cũ chỉ hỗ trợ đối soát",
      "LEGACY_CONTRACT_READ_ONLY",
    );
    if (chain.assetCode) {
      insist(
        chain.assetCode === d.escrowAsset &&
          (!d.escrowIssuer || chain.issuer === d.escrowIssuer) &&
          (!d.tokenContract || chain.tokenContractId === d.tokenContract),
        409,
        "Tài sản hợp đồng không khớp điều khoản",
        "ISSUER_MISMATCH",
      );
    }
  }
  return build(
    d,
    user.address,
    action,
    data,
    chain,
    async (current) => {
      const freshUser = await one(
        "SELECT disabled,resolver FROM users WHERE address=?",
        user.address,
      );
      return checkCommand({ ...user, ...freshUser }, current, action, b);
    },
    action === "fund" && chain.assetCode
      ? async () => {
          const pf = await preflightDeal(user, id);
          insist(pf.ok, 409, pf.message, pf.errorCode);
        }
      : action === "claim" && chain.assetCode === "USDC"
        ? () =>
            verifyClaimUsdcReadiness(
              d,
              user.address,
              d.escrowIssuer || chain.issuer || usdcIssuer(),
            )
        : undefined,
  );
}

export async function automatic(d, action, data, chain) {
  insist(d.contract === chain.contractId, 503, "Sai contract đang đối soát");
  return build(d, chain.operator, action, data, chain);
}

export async function executeCancelRefund(id, provider = stellar) {
  const initial = await deal(id);
  if (!initial.contract || initial.phase !== "CancelPending") {
    return { executed: false, phase: initial.phase };
  }
  const event = await one(
    "SELECT id,at FROM carrier_events WHERE deal=? AND leg='outbound' AND kind='NoHandover' AND state='Queued' ORDER BY at,id LIMIT 1",
    id,
  );
  if (!event) {
    return { executed: false, phase: initial.phase };
  }
  const chain = await provider(initial.contract);
  const state = await reconcile(id, chain);
  const d = await deal(id);
  if (d.phase !== "CancelPending") {
    return { executed: false, phase: d.phase };
  }
  const cancelAt = Number(state?.escrow?.cancel_at ?? 0);
  const safeAt = cancelAt > 0 ? cancelAt : Math.max(Number(event.at || 0), d.chain_since || 0);
  const intent = await automatic(
    d,
    "cancel",
    { event: event.id, at: safeAt },
    chain,
  );
  const row = await one("SELECT signed,status FROM intents WHERE hash=?", intent.hash);
  let sendError = null;
  if (row?.signed && row.status === "Submitted") {
    const sendRes = await chain.send(row.signed);
    if (sendRes?.status === "ERROR") {
      sendError = sendRes.errorResultXdr || "RPC_TX_REJECTED";
    } else {
      for (let attempt = 0; attempt < 3; attempt++) {
        await new Promise((r) => setTimeout(r, 1500));
        await reconcile(id, chain).catch(() => null);
        const latest = await deal(id);
        if (latest.phase !== "CancelPending") {
          await run(
            "UPDATE carrier_events SET state='Verified' WHERE id=? AND state='Queued'",
            event.id,
          );
          return {
            executed: true,
            hash: intent.hash,
            phase: latest.phase,
            refunded: latest.phase === "Refunded",
          };
        }
      }
    }
  }
  const latest = await deal(id);
  return {
    executed: !sendError,
    hash: intent.hash,
    phase: latest.phase,
    refunded: latest.phase === "Refunded",
    ...(sendError ? { error: sendError } : {}),
  };
}

export async function submit(user, id, b, provider = stellar) {
  const row = await one(
    "SELECT * FROM intents WHERE hash=? AND deal=?",
    string(b.hash, 64),
    id,
  );
  insist(row && row.actor === user.address, 403, "Không có quyền gửi lệnh");
  insist(!user.disabled || row.action === "claim", 403, "Tài khoản bị hạn chế");
  const d = await deal(id);
  const chain = await provider(d.contract);
  insist(d.contract === chain.contractId, 503, "Sai contract đang đối soát");
  if (row.status !== "Prepared") return view(row);
  insist(
    row.expires >= now(),
    409,
    "Lệnh đã hết hạn, cần đối soát",
    "TERMS_OR_QUOTE_STALE",
  );
  if (row.action === "fund") {
    const payload = JSON.parse(row.payload || "{}");
    if (payload.quoteId) {
      const q = await one("SELECT * FROM quotes WHERE id=?", payload.quoteId);
      insist(
        q && Number(q.expires_at) >= now(),
        409,
        "Báo giá tỷ giá đã hết hạn, cần đối soát trước khi lấy báo giá mới",
        "QUOTE_EXPIRED",
      );
    }
  }
  const xdr = string(b.signedXdr, 60000);
  chain.verify(xdr, row);
  await run(
    "UPDATE intents SET signed=?,status='Submitted' WHERE hash=? AND status='Prepared'",
    xdr,
    row.hash,
  );
  // The signed envelope is durable before the first network side effect.
  try {
    const sendRes = await chain.send(xdr);
    if (sendRes?.status === "ERROR") {
      await run(
        "UPDATE intents SET status='Failed' WHERE hash=? AND status='Submitted'",
        row.hash,
      );
      await log(id, user.address, "IntentFailed", {
        action: row.action,
        hash: row.hash,
        errorResultXdr: sendRes.errorResultXdr || null,
      });
      return {
        hash: row.hash,
        status: "Failed",
        errorCode: "RPC_TX_REJECTED",
        errorResultXdr: sendRes.errorResultXdr || null,
      };
    }
  } catch {
    /* Poll by hash even if submission timed out. */
  }
  return { hash: row.hash, status: "Submitted" };
}

export async function applyState(d, state) {
  const s = state.escrow,
    o = s.offer,
    phase = phases[s.phase];
  const onChainTermsHex = Buffer.from(o.terms).toString("hex");
  let expectedTermsHash = d.hash;
  let expectedAmount = d.amountMinor || d.terms?.amount;
  let expectedFundUntil = d.reserved_until;
  let matchedQuoteId = null;

  if (d.pricingMode === "VND_QUOTED") {
    const q = d.quoteId
      ? await one("SELECT * FROM quotes WHERE id=? AND deal=?", d.quoteId, d.id)
      : await one(
          "SELECT * FROM quotes WHERE deal=? AND binding_hash=? ORDER BY created DESC LIMIT 1",
          d.id,
          onChainTermsHex,
        );
    insist(
      q &&
        verifyQuoteHmac(q) &&
        Number(q.terms_version) === d.version &&
        q.terms_hash === d.hash,
      409,
      "Trạng thái Stellar không khớp báo giá đã chấp nhận",
    );
    expectedTermsHash = q.binding_hash;
    expectedAmount = q.rounded_usdc_minor;
    expectedFundUntil = Math.min(d.reserved_until, Number(q.expires_at));
    matchedQuoteId = q.id;
  }

  insist(
    phase &&
      o.buyer === d.buyer &&
      o.seller === d.seller &&
      String(o.amount) === String(expectedAmount) &&
      onChainTermsHex === expectedTermsHash &&
      Number(o.inspection) === d.terms?.inspection &&
      Number(o.ship_window) === d.terms?.ship_window &&
      Number(o.return_window) === d.terms?.return_window &&
      Number(o.fund_until) === expectedFundUntil,
    409,
    "Trạng thái Stellar khác điều khoản đã chấp nhận",
  );
  if (s.revision <= d.revision) return;
  await run(
    "UPDATE deals SET phase=?,revision=?,deadline=?,assigned=?,buyer_share=?,chain_since=?,funded_amount_minor=?,amount_minor=?,invite=NULL WHERE id=?",
    phase,
    s.revision,
    Number(s.deadline),
    s.resolver ?? null,
    String(s.buyer_share),
    Number(s.since),
    String(o.amount),
    String(o.amount),
    d.id,
  );
  if (matchedQuoteId) {
    await run(
      "UPDATE quotes SET status='Funded' WHERE id=? AND status IN ('Active','Locked')",
      matchedQuoteId,
    );
  }
  await run(
    "UPDATE alerts SET state='Closed' WHERE deal=? AND revision<?",
    d.id,
    s.revision,
  );
  await log(d.id, "stellar", "EscrowConfirmed", {
    phase,
    previousPhase: d.phase,
    revision: s.revision,
    ledger: state.ledger,
    fundedAmountMinor: String(o.amount),
    escrowAsset: d.escrowAsset,
    buyerShare: String(s.buyer_share),
    deadline: Number(s.deadline),
    caseHash: s.case_hash ? Buffer.from(s.case_hash).toString("hex") : null,
    decisionHash: s.decision ? Buffer.from(s.decision).toString("hex") : null,
  });
}

export async function reconcile(id, chain) {
  const initial = await deal(id);
  insist(
    initial.contract === chain.contractId,
    503,
    "Sai contract đang đối soát",
  );
  const rows = await all(
    "SELECT * FROM intents WHERE deal=? AND status IN ('Prepared','Submitted','RecoveryRequired') ORDER BY created",
    id,
  );
  if (
    initial.phase === "Processing" &&
    !rows.some((r) => r.action === "fund")
  ) {
    const anchor = await one(
      "SELECT * FROM intents WHERE deal=? AND action='fund' ORDER BY created DESC LIMIT 1",
      id,
    );
    if (anchor) rows.push(anchor);
  }
  const results = [];
  for (const row of rows) {
    const result = await chain
      .status(row.hash)
      .catch(() => ({ status: "UNKNOWN" }));
    results.push([row, result]);
    if (row.signed && result.status === "NOT_FOUND" && row.expires >= now())
      await chain.send(row.signed).catch(() => {});
  }
  const state = await chain.state(id);
  let payout = null;
  const settled = state.escrow && ["Released", "Refunded", "Split"].includes(phases[state.escrow.phase]);
  const verifiedPaid = initial.buyer_unclaimed_minor === "0" && initial.seller_unclaimed_minor === "0";
  if (settled && !verifiedPaid && chain.unclaimed) {
    payout = await chain
      .unclaimed(id, state.escrow.offer.buyer, state.escrow.offer.seller, state.ledger)
      .catch(() => null);
    if (payout) {
      const buyerShare = BigInt(state.escrow.buyer_share);
      const sellerShare = BigInt(state.escrow.offer.amount) - buyerShare;
      if (BigInt(payout.buyer) > buyerShare || BigInt(payout.seller) > sellerShare) payout = null;
    }
  }

  let fundCutoff = initial.reserved_until;
  if (initial.pricingMode === "VND_QUOTED" && initial.quoteId) {
    const q = await one("SELECT expires_at FROM quotes WHERE id=?", initial.quoteId);
    if (q) {
      fundCutoff = Math.min(initial.reserved_until, Number(q.expires_at));
    }
  }

  const cutoffProof = results.find(
    ([r, res]) =>
      r.action === "fund" &&
      Number(res.latestLedgerCloseTime) >= fundCutoff &&
      state.ledger >= res.latestLedger,
  );
  const expiredAndAbsent =
    initial.phase === "Processing" &&
    !state.escrow &&
    cutoffProof &&
    (await chain
      .absentAfter(id, cutoffProof[1].latestLedger)
      .catch(() => false));
  let receipts = [];
  if (
    state.modified &&
    state.escrow &&
    !(await one(
      "SELECT 1 FROM chain_receipts WHERE deal=? AND revision=?",
      id,
      state.escrow.revision,
    ))
  ) {
    const last = (
      await one(
        "SELECT max(ledger) AS ledger FROM chain_receipts WHERE deal=?",
        id,
      )
    ).ledger;
    // Bound event backfill to a recent window. Ledger state remains readable beyond RPC history.
    const start = Math.max(
      1,
      last || state.modified - 1000,
      state.modified - 9000,
    );
    receipts = await chain.receipts(id, start, state.modified).catch(() => []);
    if (!receipts.some((r) => r.revision === state.escrow.revision))
      receipts = await chain
        .receipts(id, state.modified, state.modified)
        .catch(() => receipts);
  }
  await atomic(async () => {
    const d = await deal(id);
    if (
      d.contract !== initial.contract ||
      d.version !== initial.version ||
      d.buyer !== initial.buyer ||
      d.reserved_until !== initial.reserved_until
    )
      return;
    if (state.escrow) {
      const nextPhase = phases[state.escrow.phase];
      const transitionedFromDispute =
        state.escrow.revision > d.revision &&
        ["Disputed", "ReturnDisputed"].includes(d.phase) &&
        ["ReturnRequired", "Released", "Refunded", "Split"].includes(nextPhase);
      await applyState(d, state);
      if (transitionedFromDispute) {
        await run(
          "UPDATE jury_cases SET settlement_status='APPLIED', resolved_at=COALESCE(resolved_at, ?) WHERE deal_id=? AND settlement_status='PENDING_ONCHAIN_EXECUTION'",
          now(),
          id,
        );
      }
      if (payout && state.escrow.revision >= d.revision) {
        const updated = await run(
          `UPDATE deals SET buyer_unclaimed_minor=?,seller_unclaimed_minor=?,payout_checked_ledger=?
           WHERE id=? AND revision=? AND (payout_checked_ledger IS NULL OR payout_checked_ledger<?)`,
          payout.buyer,
          payout.seller,
          payout.ledger,
          id,
          state.escrow.revision,
          payout.ledger,
        );
        if (updated.changes)
          await run("UPDATE alerts SET state='Closed' WHERE deal=? AND kind='PayoutReconciliationRequired'", id);
      } else if (settled && !payout && !verifiedPaid && chain.unclaimed) {
        await alert(await deal(id), "PayoutReconciliationRequired");
      }
      for (const r of receipts) {
        if (phases[r.phase] && r.revision <= state.escrow.revision)
          await run(
            "INSERT INTO chain_receipts(deal,revision,phase,hash,ledger,at) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING",
            id,
            r.revision,
            phases[r.phase],
            r.hash,
            r.ledger,
            r.at,
          );
      }
      if (
        state.modified &&
        !receipts.length &&
        !(await one(
          "SELECT 1 FROM chain_receipts WHERE deal=? AND revision=?",
          id,
          state.escrow.revision,
        ))
      )
        await alert(await deal(id), "ReceiptBackfillRequired");
    }
    for (const [r, res] of results) {
      let status =
        res.status === "SUCCESS"
          ? "Confirmed"
          : res.status === "FAILED"
            ? "Failed"
            : null;
      const time = Number(res.latestLedgerCloseTime);
      if (
        !status &&
        res.status === "NOT_FOUND" &&
        state.ledger >= res.latestLedger &&
        time > r.expires
      ) {
        status =
          Number(res.oldestLedgerCloseTime) <= r.created
            ? "Expired"
            : "RecoveryRequired";
      }
      if (
        !status ||
        status === r.status ||
        (res.ledger && state.ledger < res.ledger)
      )
        continue;
      const updated = await run(
        "UPDATE intents SET status=? WHERE hash=? AND status IN ('Prepared','Submitted','RecoveryRequired') AND status!=?",
        status,
        r.hash,
        status,
      );
      if (updated.changes)
        await log(id, r.actor, "Intent" + status, {
          action: r.action,
          hash: r.hash,
          ...(status === "Confirmed" ? JSON.parse(r.payload) : {}),
        });
    }
    if (!state.escrow && d.phase === "Processing") {
      // An auth entry may be used in another envelope until the offer/quote expires.
      // Confirm absence through the contract after that cutoff, including archive handling.
      if (
        expiredAndAbsent &&
        !(await one(
          "SELECT hash FROM intents WHERE deal=? AND action='fund' AND status='Confirmed'",
          id,
        ))
      ) {
        await run(
          "UPDATE intents SET status='Expired' WHERE deal=? AND action='fund' AND status IN ('Prepared','Submitted','RecoveryRequired')",
          id,
        );
        if (d.quoteId) {
          await run(
            "UPDATE quotes SET status='Expired' WHERE id=? AND status IN ('Active','Locked')",
            d.quoteId,
          );
        }
        if (d.pricingMode === "VND_QUOTED" && d.reserved_until > now()) {
          await run(
            "UPDATE deals SET phase='Reserved',contract=NULL,quote_id=NULL,amount_minor=NULL WHERE id=? AND phase='Processing'",
            id,
          );
          await log(id, "system", "QuoteExpiredReconciled", {
            quoteId: d.quoteId,
          });
        } else {
          await run(
            "UPDATE deals SET buyer=NULL,reserved_until=NULL,phase='AwaitingBuyer',contract=NULL,quote_id=NULL,amount_minor=? WHERE id=? AND phase='Processing'",
            d.pricingMode === "VND_QUOTED" ? null : d.terms.amount,
            id,
          );
          await log(id, "system", "ReservationReconciled");
        }
      }
    } else if (!state.escrow && d.revision > 0)
      await alert(d, "RestoreOrReconcile");
    if (
      !state.escrow &&
      d.phase === "Processing" &&
      !expiredAndAbsent &&
      now() >= fundCutoff + d.terms.review
    )
      await alert(d, "FundingRecoveryRequired");
    await run("UPDATE deals SET checked=? WHERE id=?", now(), id);
  });
  return state;
}
