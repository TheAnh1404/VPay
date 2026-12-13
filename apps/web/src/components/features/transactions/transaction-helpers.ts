import {
  formatAssetFromBaseUnits,
  formatDurationVi,
  formatUnixTimestampVi,
  parseVndInteger,
  truncateMiddle,
} from "@/lib/formatters";
import { ESCROW_PHASE_LABELS, phaseLabel, TERMS } from "@/lib/terminology";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { ApiFailure, WalletFailure } from "@/services/stellar.service";
import type {
  EscrowAsset,
  EscrowPhase,
  EscrowStatus,
  EscrowTransaction,
  LiveActivity,
  LiveDealSummary,
  LiveInvitePreview,
  LiveOrder,
} from "@/types/vpay";

export type TxRoleFilter = "all" | "buying" | "selling";

export const ALL_LIVE_PHASES: readonly EscrowPhase[] = [
  "AwaitingBuyer",
  "Reserved",
  "Processing",
  "CancelPending",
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
  "Cancelled",
] as const;

export const PHASE_LABELS: Record<string, string> = {
  ...ESCROW_PHASE_LABELS,
};

export const ACTIVITY_LABELS: Record<string, string> = {
  ...PHASE_LABELS,
  Created: "Tạo giao dịch",
  Accepted: "Đã chấp nhận điều khoản",
  InviteRotated: "Đã đổi liên kết mời",
  terms: "Cập nhật điều khoản",
  cancel: "Hủy giao dịch",
  leave: "Rời giao dịch",
  EscrowConfirmed: "Xác nhận ký quỹ thành công",
  IntentCreated: "Đã chuẩn bị giao dịch ví",
  IntentConfirmed: "Đã xác nhận trên mạng Stellar",
  IntentFailed: "Giao dịch thất bại",
  IntentExpired: "Lệnh ký đã hết hạn",
  IntentRecoveryRequired: "Cần đối soát trạng thái",
  ReservationReconciled: "Đã đối soát giữ chỗ",
  EvidenceAdded: "Đã nộp bằng chứng",
  EvidenceRequest: "Yêu cầu bổ sung bằng chứng",
  Response: "Phản hồi hồ sơ",
  DraftDecision: "Dự thảo kết luận",
  InternalNote: "Ghi chú nội bộ",
  AcceptAssignment: "Tiếp nhận phân công",
  DeclineAssignment: "Từ chối phân công",
  LabelDeclared: "Đã khai vận đơn",
  CarrierEvent: "Cập nhật từ hãng vận chuyển",
  CarrierRegistrationRequired: "Cần kiểm tra đăng ký vận đơn với hãng",
  DeadlineReminder: "Nhắc thời hạn giao dịch",
  UserPermission: "Cập nhật quyền tài khoản",
  PolicyChanged: "Ban hành chính sách",
  Denied: "Từ chối truy cập",
  Escalated: "Đã chuyển xử lý",
  fund: "Nạp ký quỹ",
  request_cancel: "Yêu cầu hủy đơn",
  release: `${TERMS.RELEASE} ký quỹ`,
  claim: `${TERMS.CLAIM} chờ từ hợp đồng`,
  CancelResponse: "Người bán phản hồi yêu cầu hủy",
  TermsChangeRequested: "Yêu cầu chỉnh điều khoản từ lời mời",
  ReturnDeliveryUpdated: "Người bán cập nhật địa chỉ nhận hàng hoàn",
  dispute: `Mở ${TERMS.DISPUTE.toLowerCase()}`,
  assign: `Phân công ${TERMS.ARBITRATOR}`,
  decide: "Thực thi phán quyết",
  shipped: "Xác minh bàn giao",
  delivered: "Xác minh giao hàng",
  incident: "Sự cố giao nhận",
  maintain: "Gia hạn lưu trữ hợp đồng",
  Declared: "Đã khai báo vận đơn",
  AcceptedShipment: "Hãng đã tiếp nhận",
  InTransit: "Đang vận chuyển",
  Delivered: "Đã giao hàng",
  Failed: "Thất bại",
  Lost: "Thất lạc",
  Conflict: "Dữ liệu mâu thuẫn",
  NoHandover: "Chưa bàn giao",
};

export function getLiveLabel(key: string): string {
  const fromPhase = phaseLabel(key);
  if (fromPhase !== key) return fromPhase;
  return ACTIVITY_LABELS[key] ?? key;
}

/**
 * Normalize VND input by stripping dots, commas, and whitespace used as thousands separators.
 */
export function parseVndInput(text: string): string {
  const digitsOnly = text.trim().replace(/[\s.,]+/g, "");
  return parseVndInteger(digitsOnly);
}

export function isFinalEscrowPhase(phase: string): boolean {
  return ["Released", "Refunded", "Split", "Cancelled"].includes(phase);
}

export function isDisputeEscrowPhase(phase: string): boolean {
  return [
    "Disputed",
    "ReturnRequired",
    "ReturnInspect",
    "ReturnDisputed",
  ].includes(phase);
}

export function isUnfundedEscrowPhase(phase: string): boolean {
  return ["AwaitingBuyer", "Reserved", "Processing"].includes(phase);
}

export function getDealRoleForAddress(
  deal: Pick<LiveDealSummary, "buyer" | "seller" | "assigned">,
  address?: string | null
): "BUYER" | "SELLER" | "RESOLVER" | "OTHER" {
  if (!address) return "OTHER";
  if (deal.seller === address) return "SELLER";
  if (deal.buyer === address) return "BUYER";
  if (deal.assigned === address) return "RESOLVER";
  return "OTHER";
}

export function getDealActiveDeadline(
  deal: Pick<LiveDealSummary, "phase" | "deadline" | "reserved_until">
): number {
  if (deal.phase === "Reserved" || deal.phase === "Processing") {
    return deal.reserved_until || 0;
  }
  return deal.deadline || 0;
}

export function getDealAsset(
  deal?:
    | Partial<Pick<LiveDealSummary, "escrowAsset" | "terms">>
    | Partial<Pick<LiveInvitePreview, "escrowAsset" | "asset">>
    | null
): EscrowAsset {
  const raw = (
    deal?.escrowAsset ||
    (deal && "terms" in deal ? deal.terms?.escrowAsset || deal.terms?.asset : undefined) ||
    (deal && "asset" in deal ? deal.asset : undefined) ||
    "XLM"
  ).toUpperCase();
  return raw === "USDC" ? "USDC" : "XLM";
}

export function getDealPrincipalMinor(
  deal?: Partial<
    Pick<
      LiveDealSummary,
      "fundedAmountMinor" | "activeQuote" | "amountMinor" | "terms"
    >
  > | null
): string {
  if (!deal) return "0";
  return (
    deal.fundedAmountMinor ||
    deal.activeQuote?.roundedUsdcMinor ||
    deal.amountMinor ||
    deal.terms?.amount ||
    "0"
  );
}

export function getDealVndInfo(
  deal?: Partial<
    Pick<
      LiveDealSummary,
      "pricingMode" | "quotedVnd" | "activeQuote" | "indicativeFx" | "terms"
    >
  > | null
): {
  vndAmount: string | null;
  mode: "locked" | "indicative";
  fxDisplay: string | null;
} {
  if (!deal) return { vndAmount: null, mode: "indicative", fxDisplay: null };
  const pricingMode = deal.pricingMode || deal.terms?.pricingMode;
  const lockedVnd =
    deal.quotedVnd ?? deal.activeQuote?.priceVnd ?? deal.terms?.amountVnd ?? null;
  if (pricingMode === "VND_QUOTED" && lockedVnd) {
    return {
      vndAmount: lockedVnd,
      mode: "locked",
      fxDisplay: deal.activeQuote?.fxRateDisplay ?? null,
    };
  }
  return {
    vndAmount: deal.indicativeFx?.indicativeVnd ?? null,
    mode: "indicative",
    fxDisplay: deal.indicativeFx?.vndPerUsdc ?? null,
  };
}

export interface Web3ErrorGuidance {
  code: string;
  title: string;
  message: string;
  recovery:
    | "enable_trustline"
    | "refresh_quote"
    | "reconcile"
    | "reconnect_wallet"
    | "reload_terms"
    | "retry"
    | "none";
}

export function classifyWeb3Error(
  err: unknown,
  fallback = "Không thể thực hiện giao dịch Stellar."
): Web3ErrorGuidance {
  if (err instanceof WalletFailure) {
    switch (err.errorCode) {
      case "WALLET_ACCOUNT_MISMATCH":
        return {
          code: err.errorCode,
          title: "Hãy chọn đúng ví của giao dịch",
          message: err.message,
          recovery: "reconnect_wallet",
        };
      case "WRONG_NETWORK":
        return {
          code: err.errorCode,
          title: "Sai mạng lưới Stellar trên Varial",
          message: err.message,
          recovery: "retry",
        };
      case "USER_REJECTED_SIGN":
        return {
          code: err.errorCode,
          title: "Bạn đã hủy thao tác ký ví",
          message: "Giao dịch chưa được gửi lên mạng Stellar. Bạn có thể kiểm tra lại và ký lại.",
          recovery: "retry",
        };
      default:
        return {
          code: err.errorCode,
          title: "Ví Varial chưa sẵn sàng",
          message: err.message,
          recovery: "reconnect_wallet",
        };
    }
  }

  if (err instanceof ApiFailure) {
    const code = err.errorCode || "";
    switch (code) {
      case "TRUSTLINE_MISSING_BUYER":
      case "TRUSTLINE_UNAUTHORIZED_BUYER":
      case "TRUSTLINE_LIMIT_BUYER":
        return {
          code,
          title:
            code === "TRUSTLINE_LIMIT_BUYER"
              ? "Hạn mức nhận USDC của ví người mua không đủ"
              : "Ví người mua chưa kích hoạt USDC",
          message:
            err.message ||
            "Tài khoản của bạn cần bật trustline USDC (+0,5 XLM dự trữ tối thiểu) trước khi giao dịch.",
          recovery: code === "TRUSTLINE_LIMIT_BUYER" ? "none" : "enable_trustline",
        };
      case "TRUSTLINE_MISSING_SELLER":
      case "TRUSTLINE_UNAUTHORIZED_SELLER":
      case "TRUSTLINE_LIMIT_SELLER":
        return {
          code,
          title:
            code === "TRUSTLINE_LIMIT_SELLER"
              ? "Hạn mức nhận USDC của người bán không đủ"
              : "Ví người bán chưa sẵn sàng nhận USDC",
          message:
            err.message ||
            "Người bán chưa kích hoạt trustline USDC (hoặc hạn mức nhận không đủ). Không thể khóa ký quỹ để tránh kẹt giải ngân.",
          recovery: "none",
        };
      case "ESCROW_CONTRACT_UNAVAILABLE":
      case "LEGACY_CONTRACT_READ_ONLY":
        return {
          code,
          title: "Hợp đồng ký quỹ chưa sẵn sàng cho giao dịch mới",
          message:
            err.message ||
            "Hợp đồng ký quỹ của tài sản này chưa được kích hoạt hoặc chỉ hỗ trợ đối soát giao dịch cũ.",
          recovery: "none",
        };
      case "ACCOUNT_NOT_FOUND_SELLER":
        return {
          code,
          title: "Ví người bán chưa được kích hoạt trên Stellar",
          message:
            err.message ||
            "Ví người bán chưa tồn tại trên mạng Stellar Testnet. Hãy nạp XLM kích hoạt tài khoản trước.",
          recovery: "none",
        };
      case "ISSUER_MISMATCH":
        return {
          code,
          title: "Sai nhà phát hành USDC (Issuer Mismatch)",
          message:
            err.message ||
            "Ví đang giữ USDC không khớp địa chỉ phát hành đang cấu hình. Hãy kích hoạt trustline USDC chuẩn.",
          recovery: "enable_trustline",
        };
      case "INSUFFICIENT_USDC":
        return {
          code,
          title: "Số dư USDC không đủ",
          message: err.message,
          recovery: "none",
        };
      case "INSUFFICIENT_XLM_RESERVE_OR_FEE":
      case "ACCOUNT_NOT_FOUND_BUYER":
        return {
          code,
          title: "Không đủ XLM khả dụng cho phí mạng hoặc dự trữ tối thiểu",
          message:
            err.message ||
            "XLM chỉ dùng cho dự trữ tài khoản (0,5 XLM/trustline) và phí mạng Stellar. Hãy nạp thêm XLM.",
          recovery: "none",
        };
      case "QUOTE_EXPIRED":
      case "QUOTE_REQUIRED":
        return {
          code,
          title: "Tỷ giá VND → USDC đã hết hạn hoặc chưa khóa",
          message:
            err.message ||
            "Cửa sổ tỷ giá đã hết hạn trước khi ký. Vui lòng lấy tỷ giá mới trước khi tiếp tục.",
          recovery: "refresh_quote",
        };
      case "PENDING_TX_IN_FLIGHT":
        return {
          code,
          title: "Đang có giao dịch nạp ký quỹ chờ xác nhận",
          message:
            err.message ||
            "Hệ thống đã ghi nhận một giao dịch đang xử lý. Hãy đối soát Stellar trước khi thử lại để tránh nạp trùng.",
          recovery: "reconcile",
        };
      case "TERMS_VERSION_STALE":
      case "TERMS_OR_QUOTE_STALE":
        return {
          code,
          title: "Điều khoản hoặc tỷ giá vừa được cập nhật",
          message:
            err.message ||
            "Điều khoản hoặc báo giá đã thay đổi. Vui lòng tải lại hoặc lấy tỷ giá mới.",
          recovery: "refresh_quote",
        };
      case "RESERVATION_EXPIRED":
        return {
          code,
          title: "Đã hết thời gian giữ chỗ",
          message: err.message,
          recovery: "reconcile",
        };
      case "RPC_TX_REJECTED":
        return {
          code,
          title: "Mạng Stellar từ chối giao dịch",
          message:
            err.message ||
            "Giao dịch bị Stellar RPC từ chối. Hãy kiểm tra lại trạng thái ví, trustline hoặc đối soát trước khi thử lại.",
          recovery: "reconcile",
        };
      default:
        if (err.status >= 502 || /timeout|timed out|rpc/i.test(err.message)) {
          return {
            code: code || "RPC_TIMEOUT_RECOVERY",
            title: "Mạng Stellar RPC phản hồi chậm",
            message:
              "Giao dịch có thể đã được phát lên mạng. Hãy bấm Đối soát Stellar để kiểm tra trạng thái sổ cái trước khi ký lại.",
            recovery: "reconcile",
          };
        }
        return {
          code: code || "SIMULATION_FAILED",
          title: "Giao dịch không thực hiện được",
          message: err.message,
          recovery: "retry",
        };
    }
  }

  const msg = err instanceof Error && err.message ? err.message : fallback;
  if (/timeout|network|fetch/i.test(msg)) {
    return {
      code: "RPC_TIMEOUT_RECOVERY",
      title: "Gián đoạn kết nối RPC / Máy chủ",
      message: msg,
      recovery: "reconcile",
    };
  }
  return {
    code: "UNKNOWN",
    title: "Lỗi thao tác",
    message: msg,
    recovery: "retry",
  };
}

export function getDealNextStepMessage(
  deal: Pick<LiveDealSummary, "phase" | "buyer" | "seller" | "escrowAsset" | "terms">,
  address?: string | null
): string {
  const isBuyer = Boolean(address && deal.buyer === address);
  const isSeller = Boolean(address && deal.seller === address);
  const asset = getDealAsset(deal);

  switch (deal.phase as EscrowPhase) {
    case "AwaitingBuyer":
      return isSeller
        ? "Chia sẻ liên kết hoặc mã QR mời để người mua xem điều khoản và giữ chỗ."
        : "Chờ người mua mở liên kết mời và chấp nhận điều khoản.";
    case "Reserved":
      return isBuyer
        ? `Kiểm tra trustline, số dư ${asset}, XLM phí mạng và ký nạp bằng ví Varial trước khi hết hạn giữ chỗ.`
        : `Người mua đã giữ chỗ. Chờ người mua ký nạp ${asset} và Stellar xác nhận.`;
    case "Processing":
      return `Giao dịch nạp ${asset} đang được đối soát trên sổ cái Stellar Testnet.`;
    case "Funded":
      return isSeller
        ? `${asset} đã khóa an toàn. Người bán cần khai báo mã vận đơn giao đi trong hạn gửi hàng.`
        : `${asset} đã khóa trong hợp đồng ký quỹ. Chờ người bán khai vận đơn và bàn giao.`;
    case "CancelPending":
      return isSeller
        ? `Người mua yêu cầu hủy & hoàn 100% ${asset}. Hãy xác nhận chưa gửi hàng để hệ thống hoàn tiền ngay hoặc phản hồi vận đơn đã bàn giao.`
        : `Đã gửi yêu cầu hủy. Khi người bán (hoặc vận chuyển) xác nhận chưa bàn giao, hệ thống sẽ hoàn 100% ${asset} về ví của bạn.`;
    case "Shipped":
      return "Đơn hàng đang vận chuyển. Mốc Đã giao hàng sẽ tự động mở cửa sổ hậu kiểm.";
    case "Inspecting":
      return isBuyer
        ? "Kiểm tra thực tế hàng hóa. Xác nhận giải ngân sớm hoặc mở khiếu nại trước khi hết hạn."
        : `Đang trong thời gian người mua hậu kiểm. Nếu hết hạn không khiếu nại, ${asset} tự động giải ngân.`;
    case "Disputed":
      return "Hồ sơ đang tranh chấp. Các bên nộp chứng cứ SHA-256 và phản hồi để Trọng tài viên xem xét.";
    case "ReturnRequired":
      return isBuyer
        ? "Trọng tài yêu cầu hoàn hàng. Người mua cần khai báo vận đơn hoàn trả trước hạn."
        : "Chờ người mua gửi trả hàng và khai báo mã vận đơn hoàn.";
    case "ReturnInspect":
      return isSeller
        ? "Hàng hoàn đã giao. Người bán kiểm tra và xác nhận quyết toán hoặc mở khiếu nại hàng hoàn."
        : "Hàng hoàn đã đến nơi. Chờ người bán kiểm tra trong hạn hậu kiểm.";
    case "ReturnDisputed":
      return "Tranh chấp hàng hoàn đang được Trọng tài viên thẩm định để quyết toán cuối cùng.";
    case "Released":
      return `Đã giải ngân ${asset} cho người bán trên Stellar Testnet.`;
    case "Refunded":
      return `Đã hoàn trả ${asset} cho người mua trên Stellar Testnet.`;
    case "Split":
      return `Đã phân chia ${asset} giữa hai bên theo phán quyết Trọng tài.`;
    case "Cancelled":
      return "Giao dịch đã hủy trước khi ký quỹ trên hợp đồng.";
    default:
      return "Theo dõi trạng thái giao dịch trên hệ thống VPay.";
  }
}

export function needsUserAction(
  deal: LiveDealSummary,
  address?: string | null
): {
  urgent: boolean;
  label: string;
  href: string;
  ctaLabel: string;
} {
  const role = getDealRoleForAddress(deal, address);
  const id = deal.id;

  if (deal.phase === "AwaitingBuyer" && role === "SELLER") {
    return {
      urgent: false,
      label: "Chờ chia sẻ lời mời",
      href: VPAY_ROUTES.APP_TX_INVITE(id),
      ctaLabel: "Chia sẻ lời mời",
    };
  }
  if (deal.phase === "Reserved" && role === "BUYER") {
    const asset = getDealAsset(deal);
    return {
      urgent: true,
      label: `Cần ký nạp ${asset} trước khi hết hạn giữ chỗ`,
      href: VPAY_ROUTES.CHECKOUT(id),
      ctaLabel: `Nạp ${asset} ký quỹ`,
    };
  }
  if (deal.phase === "CancelPending") {
    return {
      urgent: role === "SELLER",
      label:
        role === "SELLER"
          ? "Người mua yêu cầu hủy — Cần xác nhận hoàn tiền"
          : "Đang chờ xác minh hủy & hoàn tiền",
      href: VPAY_ROUTES.APP_TX_CANCEL(id),
      ctaLabel: role === "SELLER" ? "Xác nhận hoàn tiền" : "Theo dõi hoàn tiền",
    };
  }
  if (deal.phase === "Funded" && role === "SELLER") {
    return {
      urgent: true,
      label: "Đã ký quỹ — Cần khai mã vận đơn giao hàng",
      href: VPAY_ROUTES.APP_SELLER_SHIPMENT(id),
      ctaLabel: "Khai vận đơn",
    };
  }
  if (deal.phase === "Shipped") {
    return {
      urgent: false,
      label: "Đang vận chuyển",
      href: VPAY_ROUTES.APP_TX_TRACKING(id),
      ctaLabel: "Theo dõi vận đơn",
    };
  }
  if (deal.phase === "Inspecting") {
    return {
      urgent: role === "BUYER",
      label:
        role === "BUYER"
          ? "Đang hậu kiểm — Cần xác nhận hoặc khiếu nại"
          : "Người mua đang hậu kiểm",
      href: VPAY_ROUTES.APP_INSPECTION(id),
      ctaLabel: role === "BUYER" ? "Hậu kiểm & Xác nhận" : "Xem hậu kiểm",
    };
  }
  if (deal.phase === "ReturnRequired" && role === "BUYER") {
    return {
      urgent: true,
      label: "Cần khai báo vận đơn hoàn trả hàng",
      href: VPAY_ROUTES.APP_DISPUTE_RETURN_SUBMIT(id),
      ctaLabel: "Khai báo hoàn hàng",
    };
  }
  if (deal.phase === "ReturnInspect" && role === "SELLER") {
    return {
      urgent: true,
      label: "Cần kiểm tra hàng hoàn và xác nhận",
      href: VPAY_ROUTES.APP_DISPUTE_RETURN_INSPECT(id),
      ctaLabel: "Kiểm tra hàng hoàn",
    };
  }
  if (isDisputeEscrowPhase(deal.phase)) {
    return {
      urgent: true,
      label: "Đang trong quy trình phân xử / hoàn hàng",
      href: VPAY_ROUTES.APP_DISPUTE_DETAIL(id),
      ctaLabel: "Mở hồ sơ khiếu nại",
    };
  }
  if (isFinalEscrowPhase(deal.phase) && deal.phase !== "Cancelled") {
    const hasUnclaimed =
      (role === "BUYER" && BigInt(deal.buyerUnclaimedMinor ?? "0") > 0n) ||
      (role === "SELLER" && BigInt(deal.sellerUnclaimedMinor ?? "0") > 0n);
    if (hasUnclaimed) {
      return {
        urgent: true,
        label: `Có khoản ${getDealAsset(deal)} đang chờ ký nhận từ hợp đồng`,
        href: VPAY_ROUTES.APP_FINANCE_DETAIL(id),
        ctaLabel: "Nhận tiền ngay",
      };
    }
    return {
      urgent: false,
      label: "Đã tất toán trên Stellar Testnet",
      href: VPAY_ROUTES.APP_FINANCE_RECEIPT(id),
      ctaLabel: "Xem biên nhận",
    };
  }

  return {
    urgent: false,
    label: getLiveLabel(deal.phase),
    href: VPAY_ROUTES.APP_TX_DETAIL(id),
    ctaLabel: "Xem chi tiết",
  };
}

export function parseActivityBody(row: LiveActivity): Record<string, unknown> {
  try {
    const parsed = JSON.parse(row.body);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function formatActivitySummary(row: LiveActivity): string {
  const b = parseActivityBody(row);
  if (row.kind === "DeadlineReminder" && typeof b.deadline === "number") {
    const task = b.phase === "ReturnRequired" ? "Gửi hàng hoàn" :
      b.phase === "ReturnInspect" ? "Kiểm tra hàng hoàn" : "Kiểm tra hàng đã nhận";
    return `${task} trước ${formatUnixTimestampVi(b.deadline)}`;
  }
  const parts: string[] = [];
  if (typeof b.phase === "string") parts.push(getLiveLabel(b.phase));
  if (typeof b.action === "string") parts.push(getLiveLabel(b.action));
  if (typeof b.kind === "string") parts.push(getLiveLabel(b.kind));
  if (typeof b.status === "string") parts.push(getLiveLabel(b.status));
  if (typeof b.tracking === "string") parts.push(`Mã vận đơn: ${b.tracking}`);
  if (typeof b.content === "string") parts.push(b.content);
  if (typeof b.rationale === "string") parts.push(b.rationale);
  if (typeof b.reason === "string") parts.push(b.reason);
  if (typeof b.request === "string") parts.push(`Yêu cầu: ${b.request}`);
  if (typeof b.buyerShare === "string") {
    const shareAsset = typeof b.asset === "string" ? b.asset : "đơn vị ký quỹ";
    parts.push(
      `Hoàn người mua: ${formatAssetFromBaseUnits(b.buyerShare, shareAsset, { showUnit: typeof b.asset === "string" })}`
    );
  }
  if (b.target === "buyer" || b.target === "seller") {
    parts.push(
      `Bên phản hồi: ${b.target === "buyer" ? "Người mua" : "Người bán"}`
    );
  }
  if (typeof b.due === "number" && b.due > 0) {
    parts.push(`Hạn: ${formatUnixTimestampVi(b.due)}`);
  }
  return parts.join(" • ") || "Ghi nhận sự kiện hệ thống";
}

export function canUserOpenDispute(
  order: Pick<LiveOrder, "phase" | "deadline" | "buyer" | "seller">,
  address?: string | null,
  nowUnix = Math.floor(Date.now() / 1000)
): boolean {
  if (!address) return false;
  const isBuyer = order.buyer === address;
  const isSeller = order.seller === address;
  if (!isBuyer && !isSeller) return false;

  switch (order.phase) {
    case "Funded":
    case "CancelPending":
    case "Shipped":
      return true;
    case "Inspecting":
      return nowUnix < order.deadline;
    case "ReturnInspect":
      return isSeller && nowUnix < order.deadline;
    case "ReturnRequired":
      return nowUnix >= order.deadline;
    default:
      return false;
  }
}

export function canUserUploadEvidence(
  order: Pick<LiveOrder, "phase" | "revision" | "buyer" | "seller">,
  address?: string | null
): boolean {
  if (!address || isFinalEscrowPhase(order.phase)) return false;
  if (order.seller === address) return true;
  if (order.buyer === address && order.revision > 0) return true;
  return false;
}

export function inviteStorageKey(address: string, dealId: string): string {
  return `vpay:invite:${address}:${dealId}`;
}

export function saveInviteToken(
  address: string,
  dealId: string,
  token: string
): void {
  if (typeof window === "undefined" || !address || !dealId || !token) return;
  try {
    sessionStorage.setItem(inviteStorageKey(address, dealId), token);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadInviteToken(address: string, dealId: string): string {
  if (typeof window === "undefined" || !address || !dealId) return "";
  try {
    return sessionStorage.getItem(inviteStorageKey(address, dealId)) || "";
  } catch {
    return "";
  }
}

export function formatDealWindowsSummary(order: LiveOrder | LiveDealSummary): string {
  return `Hậu kiểm ${formatDurationVi(order.terms.inspection)} • Gửi hàng ${formatDurationVi(order.terms.ship_window)} • Hoàn hàng ${formatDurationVi(order.terms.return_window)}`;
}

export function shortenAddress(addr?: string | null): string {
  return addr ? truncateMiddle(addr, 6, 4) : "Chưa có";
}

/* ---------------------------------------------------------------------------
 * Minimal ISO-18004 QR Code Matrix Generator (Byte mode, ECC Level L, V1..V10)
 * Generates genuinely scannable SVG QR codes with zero external dependencies.
 * ------------------------------------------------------------------------- */

const QR_CAPACITY_BYTES_L = [
  0, 17, 32, 53, 78, 106, 134, 154, 192, 230, 271,
];
// [ecPerBlock, data1, count1, data2, count2] for ECC Level L
const QR_RS_L: Record<number, [number, number, number, number, number]> = {
  1: [7, 19, 1, 0, 0],
  2: [10, 34, 1, 0, 0],
  3: [15, 55, 1, 0, 0],
  4: [20, 80, 1, 0, 0],
  5: [26, 108, 1, 0, 0],
  6: [18, 68, 2, 0, 0],
  7: [20, 78, 2, 0, 0],
  8: [24, 97, 2, 0, 0],
  9: [30, 116, 2, 0, 0],
  10: [18, 68, 2, 69, 2],
};
const QR_ALIGN_POS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(deg: number): number[] {
  let poly = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: number[], ecCount: number): number[] {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Array(data.length + ecCount).fill(0);
  for (let i = 0; i < data.length; i++) res[i] = data[i];
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(text));
  let version = 1;
  while (version <= 10 && bytes.length > QR_CAPACITY_BYTES_L[version]) {
    version++;
  }
  if (version > 10) {
    // Truncate safely if an unusually long custom origin is passed
    version = 10;
    bytes.length = QR_CAPACITY_BYTES_L[10];
  }

  const [ecPerBlock, d1, c1, d2, c2] = QR_RS_L[version];
  const totalDataCodewords = d1 * c1 + d2 * c2;
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Mode: Byte (0100), Length (8 bits for V1-9, 16 bits for V10+)
  pushBits(0b0100, 4);
  pushBits(bytes.length, version >= 10 ? 16 : 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = totalDataCodewords * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    dataCodewords.push(v);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataCodewords.length < totalDataCodewords) {
    dataCodewords.push(padBytes[padIdx % 2]);
    padIdx++;
  }

  // Split into RS blocks & interleave
  const blocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (let i = 0; i < c1; i++) {
    const blk = dataCodewords.slice(offset, offset + d1);
    offset += d1;
    blocks.push(blk);
    ecBlocks.push(rsEncode(blk, ecPerBlock));
  }
  for (let i = 0; i < c2; i++) {
    const blk = dataCodewords.slice(offset, offset + d2);
    offset += d2;
    blocks.push(blk);
    ecBlocks.push(rsEncode(blk, ecPerBlock));
  }

  const finalCodewords: number[] = [];
  const maxDataLen = Math.max(d1, d2);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of blocks) {
      if (i < blk.length) finalCodewords.push(blk[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const ec of ecBlocks) finalCodewords.push(ec[i]);
  }
  // Remainder bits (V2-6: 7 bits; V7-10: 0 bits)
  const finalBits: number[] = [];
  for (const cw of finalCodewords) {
    for (let i = 7; i >= 0; i--) finalBits.push((cw >> i) & 1);
  }
  const rem = version >= 2 && version <= 6 ? 7 : 0;
  for (let i = 0; i < rem; i++) finalBits.push(0);

  const size = version * 4 + 17;
  const grid: Array<Array<number | null>> = Array.from({ length: size }, () =>
    Array<number | null>(size).fill(null)
  );
  const reserved: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false)
  );

  const setFixed = (r: number, c: number, val: number) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    grid[r][c] = val;
    reserved[r][c] = true;
  };

  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inBorder = dr === -1 || dr === 7 || dc === -1 || dc === 7;
        const inOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFixed(r, c, !inBorder && (inOuter || inInner) ? 1 : 0);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const bit = i % 2 === 0 ? 1 : 0;
    if (!reserved[6][i]) setFixed(6, i, bit);
    if (!reserved[i][6]) setFixed(i, 6, bit);
  }

  // Alignment patterns
  const align = QR_ALIGN_POS[version];
  for (const ar of align) {
    for (const ac of align) {
      if (reserved[ar][ac]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const val =
            Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0)
              ? 1
              : 0;
          setFixed(ar + dr, ac + dc, val);
        }
      }
    }
  }

  // Reserve format info + dark module
  for (let i = 0; i < 9; i++) {
    if (!reserved[8][i]) setFixed(8, i, 0);
    if (!reserved[i][8]) setFixed(i, 8, 0);
  }
  for (let i = 0; i < 8; i++) {
    setFixed(8, size - 1 - i, 0);
  }
  for (let i = 0; i < 7; i++) {
    setFixed(size - 1 - i, 8, 0);
  }
  setFixed(4 * version + 9, 8, 1);

  // Reserve version info for V7+
  if (version >= 7) {
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) {
        setFixed(i, size - 11 + j, 0);
        setFixed(size - 11 + j, i, 0);
      }
    }
  }

  // Place data bits (mask 0: (r + c) % 2 === 0)
  // Format info for ECC L (01) + Mask 0 (000) -> 01000 -> BCH = 111011111000100
  const maskFn = (r: number, c: number) => (r + c) % 2 === 0;
  let bitIdx = 0;
  let dirUp = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const row = dirUp ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[row][c]) continue;
        const bit = bitIdx < finalBits.length ? finalBits[bitIdx++] : 0;
        grid[row][c] = bit ^ (maskFn(row, c) ? 1 : 0);
      }
    }
    dirUp = !dirUp;
  }

  // Apply Format Info (ECC L, Mask 0 -> 0x77c4)
  const formatBits = 0b111011111000100;
  const fBit = (idx: number) => (formatBits >> (14 - idx)) & 1;
  const fCoordsA: Array<[number, number]> = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ];
  const fCoordsB: Array<[number, number]> = [
    [size - 1, 8],
    [size - 2, 8],
    [size - 3, 8],
    [size - 4, 8],
    [size - 5, 8],
    [size - 6, 8],
    [size - 7, 8],
    [8, size - 8],
    [8, size - 7],
    [8, size - 6],
    [8, size - 5],
    [8, size - 4],
    [8, size - 3],
    [8, size - 2],
    [8, size - 1],
  ];
  for (let i = 0; i < 15; i++) {
    const bit = fBit(i);
    grid[fCoordsA[i][0]][fCoordsA[i][1]] = bit;
    grid[fCoordsB[i][0]][fCoordsB[i][1]] = bit;
  }

  // Apply Version Info for V7-10
  if (version >= 7) {
    const VERSION_BITS: Record<number, number> = {
      7: 0x07c94,
      8: 0x085bc,
      9: 0x09a99,
      10: 0x0a4d3,
    };
    const vBits = VERSION_BITS[version];
    for (let i = 0; i < 18; i++) {
      const bit = (vBits >> i) & 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      grid[r][c] = bit;
      grid[c][r] = bit;
    }
  }

  return grid.map((row) => row.map((v) => v === 1));
}

export function buildQrSvgString(text: string): string {
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const quiet = 4;
  const viewSize = n + quiet * 2;
  const rects: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" width="220" height="220" shape-rendering="crispEdges"><rect width="${viewSize}" height="${viewSize}" fill="#ffffff"/><g fill="#161c24">${rects.join("")}</g></svg>`;
}

/* ---------------------------------------------------------------------------
 * Zero-mock Legacy Compatibility Exports (kept until fe-public migrates)
 * ------------------------------------------------------------------------- */

export async function listMergedTransactions(): Promise<EscrowTransaction[]> {
  return escrowService.listTransactions();
}

export async function findTransactionByIdOrCode(
  idOrCode: string
): Promise<EscrowTransaction | null> {
  return escrowService.getTransactionById(idOrCode);
}

export async function findTransactionByTokenOrId(
  token: string
): Promise<EscrowTransaction | null> {
  return escrowService.getTransactionByInviteToken(token);
}

export function normalizeRoleParam(raw?: string | null): "all" | "buyer" | "seller" {
  const val = raw?.toLowerCase();
  if (val === "buyer" || val === "seller") return val;
  return "all";
}

export function getUserParticipation(tx: EscrowTransaction): {
  isBuyer: boolean;
  isSeller: boolean;
  primaryRole: "BUYER" | "SELLER";
} {
  const sellerFocused: EscrowStatus[] = [
    "DRAFT",
    "PENDING_BUYER_JOIN",
    "ESCROW_LOCKED",
  ];
  return {
    isBuyer: Boolean(tx.buyer),
    isSeller: true,
    primaryRole: sellerFocused.includes(tx.status) ? "SELLER" : "BUYER",
  };
}

export function isUnfundedEscrowStatus(status: EscrowStatus): boolean {
  return (
    status === "DRAFT" ||
    status === "PENDING_BUYER_JOIN" ||
    status === "AWAITING_PAYMENT"
  );
}

export function getFinancialBreakdown(tx: EscrowTransaction) {
  return {
    buyerFeeShare: 0,
    sellerFeeShare: 0,
    buyerTotalPayable: tx.amountVnd,
    sellerNetPayout: tx.amountVnd,
    feePayerLabel: "Phí nền tảng 0% (Testnet)",
  };
}

export function getPaymentMethodLabel(method: EscrowTransaction["paymentMethod"]) {
  switch (method) {
    case "VIETQR_VND":
      return "VND quy đổi USDC trên Stellar Testnet";
    case "STELLAR_USDC":
      return "USDC trên Stellar Testnet";
    case "STELLAR_XLM":
      return "XLM trên Stellar Testnet";
  }
}
