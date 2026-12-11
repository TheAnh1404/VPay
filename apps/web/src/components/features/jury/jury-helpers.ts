import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  getUnixCountdownParts,
} from "@/lib/formatters";
import { ApiFailure } from "@/services/stellar.service";
import type {
  JuryAssignmentStatus,
  JuryCaseStatus,
  JurySide,
} from "@/types/vpay";

export function formatUsdcMinor(
  minor: string | number | bigint | null | undefined
): string {
  return formatAssetFromBaseUnits(minor ?? "0", "USDC", {
    showUnit: true,
    minDecimals: 2,
  });
}

export function getJuryErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiFailure) return err.message;
  if (err instanceof Error && err.message.trim()) return err.message;
  return fallback;
}

export interface JuryStatusMeta {
  label: string;
  description: string;
  badgeVariant: "info" | "warning" | "emerald" | "accent" | "secondary" | "destructive";
  stepIndex: number; // 0..4 for the 5-stage tracker
}

export function getJuryStatusMeta(status: JuryCaseStatus): JuryStatusMeta {
  switch (status) {
    case "Open":
      return {
        label: "Mới tiếp nhận",
        description: "Hồ sơ khiếu nại đã được ẩn danh hóa thông tin cá nhân.",
        badgeVariant: "info",
        stepIndex: 0,
      };
    case "Juror_Selection":
      return {
        label: "Đang chọn 9 thẩm phán",
        description:
          "Hệ thống đang chọn ngẫu nhiên 9 thẩm phán đủ điều kiện và không xung đột lợi ích.",
        badgeVariant: "warning",
        stepIndex: 1,
      };
    case "Timeout_Reassign":
      return {
        label: "Đang chọn bổ sung thẩm phán",
        description:
          "Một số vị trí hết hạn phản hồi, hệ thống đang rút thăm ngẫu nhiên người thay thế.",
        badgeVariant: "warning",
        stepIndex: 1,
      };
    case "Voting_Hidden":
      return {
        label: "Đang xét xử kín",
        description:
          "9 thẩm phán đang xem xét chứng cứ ẩn danh và bỏ phiếu niêm phong bí mật.",
        badgeVariant: "accent",
        stepIndex: 2,
      };
    case "Tallying":
      return {
        label: "Đang mở niêm phong & tổng hợp",
        description:
          "Hệ thống đang đối chiếu cam kết phiếu bầu kín và tổng hợp kết quả.",
        badgeVariant: "info",
        stepIndex: 3,
      };
    case "Resolved":
      return {
        label: "Đã có phán quyết",
        description:
          "Hội đồng đã chốt phán quyết cuối cùng và kích hoạt bước xử lý ký quỹ.",
        badgeVariant: "emerald",
        stepIndex: 4,
      };
  }
}

export function getAssignmentStatusMeta(status: JuryAssignmentStatus): {
  label: string;
  variant: "warning" | "info" | "emerald" | "secondary" | "destructive" | "outline";
} {
  switch (status) {
    case "INVITED":
      return { label: "Lời mời mới", variant: "warning" };
    case "ACCEPTED":
      return { label: "Chờ bỏ phiếu kín", variant: "info" };
    case "COMMITTED":
      return { label: "Đã niêm phong phiếu", variant: "emerald" };
    case "SETTLED":
      return { label: "Đã tất toán", variant: "emerald" };
    case "DECLINED":
      return { label: "Đã từ chối", variant: "outline" };
    case "EXPIRED":
      return { label: "Hết hạn nhận án", variant: "secondary" };
    case "TIMED_OUT":
      return { label: "Quá hạn bỏ phiếu", variant: "destructive" };
  }
}

export function getSideLabel(side: JurySide | null | undefined): string {
  if (side === "BUYER") return "Người mua thắng";
  if (side === "SELLER") return "Người bán thắng";
  return "Chưa xác định";
}

export function formatRelativeTimeVi(unixSeconds: number): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diff < 60) return "Vừa xong";
  if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
  if (diff < 604800) return `${Math.floor(diff / 86400)} ngày trước`;
  return formatUnixTimestampVi(unixSeconds);
}

export function getCountdownInfo(targetUnix: number | null | undefined, nowUnix: number) {
  if (!targetUnix || targetUnix <= 0) {
    return { label: "—", expired: false, urgent: false };
  }
  const diff = targetUnix - nowUnix;
  const parts = getUnixCountdownParts(targetUnix);
  return {
    label: parts.label,
    expired: diff <= 0,
    urgent: diff > 0 && diff <= 300,
  };
}

/**
 * Client-side PII preview scrubber matching backend redaction categories
 * so Buyer/Seller see how sensitive details are masked before submitting.
 */
export function previewRedactPii(input: string): {
  redacted: string;
  maskedCount: number;
  categories: string[];
} {
  let text = input;
  let maskedCount = 0;
  const categories = new Set<string>();

  // Emails
  text = text.replace(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    () => {
      maskedCount += 1;
      categories.add("Email");
      return "[email đã ẩn]";
    }
  );

  // Vietnamese / International phone numbers
  text = text.replace(/(?:\+?84|0)(?:[\s.-]?\d){8,10}\b/g, () => {
    maskedCount += 1;
    categories.add("Số điện thoại");
    return "[SĐT đã ẩn]";
  });

  // 9-12 digit CCCD / CMND / ID numbers
  text = text.replace(/\b\d{9,12}\b/g, () => {
    maskedCount += 1;
    categories.add("Số CCCD/Định danh");
    return "[CCCD đã ẩn]";
  });

  // Address keywords
  text = text.replace(
    /(?:số nhà|đường|phường|xã|quận|huyện|tỉnh|tp\.?)\s+[^\n,;.]{2,40}/gi,
    () => {
      maskedCount += 1;
      categories.add("Địa chỉ");
      return "[địa chỉ đã ẩn]";
    }
  );

  return {
    redacted: text,
    maskedCount,
    categories: Array.from(categories),
  };
}

export function generateVoteSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function computeVoteCommitmentHash(
  caseId: string,
  jurorAccountId: string,
  choice: JurySide,
  salt: string
): Promise<string> {
  const payload = `${caseId}:${jurorAccountId}:${choice}:${salt}`;
  if (typeof window === "undefined" || !window.crypto?.subtle) {
    throw new Error("Trình duyệt không hỗ trợ mã hóa phiếu bầu kín SHA-256.");
  }
  const encoded = new TextEncoder().encode(payload);
  const digest = await window.crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
}

export const JURY_CATEGORIES = [
  "Sai lệch mô tả sản phẩm",
  "Hư hỏng khi vận chuyển",
  "Thiếu phụ kiện / số lượng",
  "Nghi ngờ hàng giả / đã sửa chữa",
  "Tranh chấp giao nhận / hoàn hàng",
  "Khác",
] as const;
