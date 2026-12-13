import { formatDurationVi } from "@/lib/formatters";
import type { EscrowPhase } from "@/types/vpay";

/**
 * Canonical Vietnamese domain terminology for VPay UI copy.
 */
export const TERMS = {
  DEAL: "Giao dịch",
  SELLER_ORDER: "Đơn bán",
  INSPECTION: "Hậu kiểm",
  DISPUTE: "Khiếu nại",
  RETURN_DISPUTED: "Khiếu nại hàng hoàn",
  ARBITRATOR: "Trọng tài viên",
  ARBITRATION_PORTAL: "Cổng Trọng tài viên",
  JURY: "Hội đồng Cộng đồng",
  JURY_SHORT: "Hội đồng",
  CLAIM: "Nhận tiền",
  RELEASE: "Giải ngân",
  REFUND: "Hoàn tiền",
  SPLIT: "Chia tiền",
  WALLET: "Ví",
  VARIAL_WALLET: "ví Varial",
} as const;

/**
 * Canonical Vietnamese labels for the 15 Soroban/backend EscrowPhase values.
 */
export const ESCROW_PHASE_LABELS: Record<EscrowPhase, string> = {
  AwaitingBuyer: "Chờ người mua",
  Reserved: "Đã giữ chỗ",
  Processing: "Đang đối soát ký quỹ",
  CancelPending: "Chờ xác minh hủy",
  Funded: "Đã ký quỹ",
  Shipped: "Đang giao hàng",
  Inspecting: "Đang hậu kiểm",
  Disputed: "Đang khiếu nại",
  ReturnRequired: "Chờ trả hàng",
  ReturnInspect: "Kiểm tra hàng hoàn",
  ReturnDisputed: "Khiếu nại hàng hoàn",
  Released: "Đã giải ngân",
  Refunded: "Đã hoàn tiền",
  Split: "Đã chia tiền",
  Cancelled: "Đã hủy",
};

/**
 * Returns the Vietnamese label for any EscrowPhase (falls back to the raw string if unknown).
 */
export function phaseLabel(phase: string): string {
  return (ESCROW_PHASE_LABELS as Record<string, string>)[phase] ?? phase;
}

/**
 * Formats an inspection window label with optional dynamic duration (e.g. "Hậu kiểm 72 giờ").
 */
export function inspectionWindowLabel(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return TERMS.INSPECTION;
  return `${TERMS.INSPECTION} ${formatDurationVi(seconds)}`;
}
