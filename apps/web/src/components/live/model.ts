import type {
  EscrowPhase,
  LiveActivity,
  LiveDealSummary,
  LiveInviteTerms,
  LiveOpsDeal,
  LiveOrder,
  LivePolicy,
  LivePortfolio,
  LiveReceipt,
  LiveTerms,
  LiveUser,
} from "@/types/vpay";

export type User = LiveUser;
export type Terms = LiveTerms;
export type Summary = LiveDealSummary;
export type Receipt = LiveReceipt;
export type Activity = LiveActivity;
export type Order = LiveOrder;
export type Invite = LiveInviteTerms;
export type Portfolio = LivePortfolio;
export type Policy = LivePolicy;
export type OpsDeal = LiveOpsDeal;

export const ALL_ESCROW_PHASES: readonly EscrowPhase[] = [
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

export const phases: Record<string, string> = {
  AwaitingBuyer: "Chờ người mua",
  Reserved: "Đã giữ chỗ",
  Processing: "Đang đối soát ký quỹ",
  CancelPending: "Chờ xác minh hủy",
  Funded: "Đã ký quỹ",
  Shipped: "Đang giao hàng",
  Inspecting: "Đang hậu kiểm",
  Disputed: "Đang phân xử",
  ReturnRequired: "Chờ trả hàng",
  ReturnInspect: "Kiểm tra hàng hoàn",
  ReturnDisputed: "Phân xử hàng hoàn",
  Released: "Đã giải ngân",
  Refunded: "Đã hoàn tiền",
  Split: "Đã phân chia",
  Cancelled: "Đã hủy",
};

export const statuses: Record<string, string> = {
  ...phases,
  Created: "Tạo giao dịch",
  Accepted: "Đã chấp nhận",
  InviteRotated: "Đã đổi lời mời",
  terms: "Đổi điều khoản",
  cancel: "Hủy giao dịch",
  leave: "Rời giao dịch",
  EscrowConfirmed: "Stellar xác nhận escrow",
  IntentCreated: "Đã chuẩn bị lệnh",
  IntentConfirmed: "Đã xác nhận lệnh",
  IntentFailed: "Lệnh thất bại",
  IntentExpired: "Lệnh hết hạn",
  IntentRecoveryRequired: "Cần đối soát lệnh",
  ReservationReconciled: "Đã đối soát giữ chỗ",
  EvidenceAdded: "Đã nộp chứng cứ",
  EvidenceRequest: "Yêu cầu bổ sung",
  Response: "Phản hồi",
  DraftDecision: "Dự thảo kết luận",
  InternalNote: "Ghi chú nội bộ",
  AcceptAssignment: "Tiếp nhận hồ sơ",
  DeclineAssignment: "Từ chối phân công",
  LabelDeclared: "Đã khai vận đơn",
  CarrierEvent: "Cập nhật từ hãng mô phỏng",
  UserPermission: "Cập nhật quyền tài khoản",
  PolicyChanged: "Ban hành chính sách",
  Denied: "Từ chối truy cập",
  Escalated: "Đã chuyển xử lý",
  Open: "Đang mở",
  Closed: "Đã đóng",
  Prepared: "Chờ ký",
  Submitted: "Chờ Stellar",
  Confirmed: "Đã xác nhận",
  Failed: "Thất bại",
  Expired: "Đã hết hạn",
  RecoveryRequired: "Cần đối soát",
  Unpaid: "Chưa ký quỹ",
  ReceiptBackfillRequired: "Cần bổ sung biên nhận từ Stellar",
  RestoreOrReconcile: "Cần khôi phục hoặc đối soát escrow",
  fund: "Nạp ký quỹ",
  request_cancel: "Yêu cầu hủy",
  release: "Giải ngân",
  dispute: "Mở khiếu nại",
  assign: "Phân công",
  decide: "Thực thi kết luận",
  shipped: "Xác minh bàn giao",
  delivered: "Xác minh giao hàng",
  incident: "Sự cố giao nhận",
  maintain: "Gia hạn lưu trữ",
  Declared: "Đã khai báo",
  InTransit: "Đang vận chuyển",
  Delivered: "Đã giao",
  Lost: "Thất lạc",
  Conflict: "Dữ liệu mâu thuẫn",
  NoHandover: "Chưa bàn giao",
  ReviewOverdue: "Quá hạn rà soát",
  ReconciliationRequired: "Cần đối soát",
  ResolverReassignmentRequired: "Cần phân công lại",
  ManualRetryRequired: "Cần xử lý thủ công",
};

export const label = (s: string) => statuses[s] ?? s;

export const finalPhase = (s: string) =>
  ["Released", "Refunded", "Split", "Cancelled"].includes(s);

export const disputePhases = [
  "Disputed",
  "ReturnRequired",
  "ReturnInspect",
  "ReturnDisputed",
];

export const short = (s: string) =>
  s.length > 17 ? s.slice(0, 7) + "…" + s.slice(-6) : s;

export const date = (s: number) =>
  s
    ? new Date(s * 1000).toLocaleString("vi-VN", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "—";

export function duration(seconds: number) {
  if (!seconds || seconds <= 0) return "0 giây";
  if (seconds % 86400 === 0) return seconds / 86400 + " ngày";
  if (seconds % 3600 === 0) return seconds / 3600 + " giờ";
  if (seconds % 60 === 0) return seconds / 60 + " phút";
  return seconds + " giây";
}

export function xlm(value: string) {
  const n = BigInt(value || "0");
  const tail = (n % 10000000n).toString().padStart(7, "0").replace(/0+$/, "");
  return (n / 10000000n).toLocaleString("vi-VN") + (tail ? "," + tail : "");
}

export function stroops(text: string) {
  const m = /^(\d+)(?:[.,](\d{1,7}))?$/.exec(text.trim());
  if (!m) throw new Error("Nhập số XLM với tối đa 7 chữ số thập phân.");
  const n = BigInt(m[1]) * 10000000n + BigInt((m[2] || "").padEnd(7, "0"));
  if (n > 9223372036854775807n) {
    throw new Error("Số XLM vượt giới hạn của Stellar.");
  }
  return String(n);
}

export const dealPath = (id: string) =>
  "/app/transactions/" + encodeURIComponent(id);

export function inviteToken(input: string) {
  const value = input.trim();
  let token = value;
  if (!/^[a-f\d]{64}$/i.test(value)) {
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin) {
      throw new Error("Liên kết mời phải thuộc VPay trên trang này.");
    }
    token =
      /^\/join\/([a-f\d]{64})(?:\/agreement)?\/?$/i.exec(url.pathname)?.[1] ??
      (url.pathname === "/testnet" ? url.searchParams.get("invite") : null) ??
      "";
  }
  if (!/^[a-f\d]{64}$/i.test(token)) {
    throw new Error("Mã mời phải gồm 64 ký tự lấy từ liên kết người bán gửi.");
  }
  return token;
}

export function bodyOf(row: Activity): Record<string, unknown> {
  try {
    return JSON.parse(row.body);
  } catch {
    return {};
  }
}
