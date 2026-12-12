import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  getUnixCountdownParts,
} from "@/lib/formatters";
import { ApiFailure } from "@/services/stellar.service";
import type {
  JuryAssignmentStatus,
  JuryCaseStatus,
  JuryClaimStatus,
  JurySide,
} from "@/types/vpay";

export const DEFAULT_JURY_STAKE_MINOR = "20000000"; // 2.00 USDC (7 decimals)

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

export function getClaimStatusMeta(status?: JuryClaimStatus | null): {
  label: string;
  variant: "warning" | "info" | "emerald" | "secondary" | "destructive" | "outline";
} {
  switch (status) {
    case "LOCKED":
      return { label: "Đang khóa on-chain", variant: "info" };
    case "CLAIMABLE":
      return { label: "Sẵn sàng nhận về ví", variant: "warning" };
    case "CLAIMED":
      return { label: "Đã nhận về ví", variant: "emerald" };
    case "SLASHED":
      return { label: "Bị khấu trừ", variant: "destructive" };
    case "NONE":
    default:
      return { label: "Chưa cược", variant: "secondary" };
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

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error("Salt không hợp lệ (cần đúng 64 ký tự hex / 32 bytes).");
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Generate a 32-byte random salt encoded as a 64-char lowercase hex string.
 */
export function generateVoteSalt(): string {
  const bytes = new Uint8Array(32);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj?.getRandomValues) {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

/**
 * Shared commitment hash matching backend Node.js & Soroban VPayJuryContract:
 *   caseIdBytes = sha256(utf8(caseId)) [32B]
 *   sideByte    = Uint8Array([choice === "BUYER" ? 1 : 2]) [1B]
 *   saltBytes   = hexToBytes(saltHex) [32B]
 *   commitment  = sha256(concat(caseIdBytes, sideByte, saltBytes)) [32B hex]
 */
export async function computeVoteCommitmentHash(
  caseId: string,
  choice: JurySide,
  saltHex: string
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Trình duyệt không hỗ trợ mã hóa phiếu bầu kín SHA-256.");
  }
  const caseIdEncoded = new TextEncoder().encode(caseId);
  const caseIdDigest = await subtle.digest("SHA-256", caseIdEncoded);
  const caseIdBytes = new Uint8Array(caseIdDigest);
  const sideByte = new Uint8Array([choice === "BUYER" ? 1 : 2]);
  const saltBytes = hexToBytes(saltHex);

  const preimage = new Uint8Array(
    caseIdBytes.length + sideByte.length + saltBytes.length
  );
  preimage.set(caseIdBytes, 0);
  preimage.set(sideByte, caseIdBytes.length);
  preimage.set(saltBytes, caseIdBytes.length + sideByte.length);

  const commitmentDigest = await subtle.digest("SHA-256", preimage);
  return bytesToHex(new Uint8Array(commitmentDigest));
}

export const JURY_CATEGORIES = [
  "Sai lệch mô tả sản phẩm",
  "Hư hỏng khi vận chuyển",
  "Thiếu phụ kiện / số lượng",
  "Nghi ngờ hàng giả / đã sửa chữa",
  "Tranh chấp giao nhận / hoàn hàng",
  "Khác",
] as const;
