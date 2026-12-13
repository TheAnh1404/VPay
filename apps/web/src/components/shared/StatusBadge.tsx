import React from "react";
import {
  CheckCircle2,
  Clock,
  Lock,
  Truck,
  AlertTriangle,
  Scale,
  XCircle,
  FileEdit,
  QrCode,
  RotateCcw,
  RefreshCw,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { phaseLabel } from "@/lib/terminology";
import type {
  DisputeStatus,
  EscrowPhase,
  EscrowStatus,
  IntentStatus,
  ShipmentLegStatus,
} from "@/types/vpay";

type AnyStatus =
  | EscrowPhase
  | IntentStatus
  | ShipmentLegStatus
  | EscrowStatus
  | DisputeStatus
  | string;

interface StatusMeta {
  label: string;
  variant: NonNullable<BadgeProps["variant"]>;
  icon: React.ComponentType<{ className?: string }>;
}

const STATUS_MAP: Record<string, StatusMeta> = {
  // Canonical 15 live Soroban/Backend EscrowPhases
  AwaitingBuyer: {
    label: phaseLabel("AwaitingBuyer"),
    variant: "info",
    icon: Clock,
  },
  Reserved: {
    label: phaseLabel("Reserved"),
    variant: "warning",
    icon: Clock,
  },
  Processing: {
    label: phaseLabel("Processing"),
    variant: "info",
    icon: RefreshCw,
  },
  CancelPending: {
    label: phaseLabel("CancelPending"),
    variant: "warning",
    icon: Clock,
  },
  Funded: {
    label: phaseLabel("Funded"),
    variant: "emerald",
    icon: Lock,
  },
  Shipped: {
    label: phaseLabel("Shipped"),
    variant: "info",
    icon: Truck,
  },
  Inspecting: {
    label: phaseLabel("Inspecting"),
    variant: "accent",
    icon: Clock,
  },
  Disputed: {
    label: phaseLabel("Disputed"),
    variant: "destructive",
    icon: AlertTriangle,
  },
  ReturnRequired: {
    label: phaseLabel("ReturnRequired"),
    variant: "warning",
    icon: RotateCcw,
  },
  ReturnInspect: {
    label: phaseLabel("ReturnInspect"),
    variant: "accent",
    icon: Clock,
  },
  ReturnDisputed: {
    label: phaseLabel("ReturnDisputed"),
    variant: "destructive",
    icon: Scale,
  },
  Released: {
    label: phaseLabel("Released"),
    variant: "emerald",
    icon: CheckCircle2,
  },
  Refunded: {
    label: phaseLabel("Refunded"),
    variant: "secondary",
    icon: RotateCcw,
  },
  Split: {
    label: phaseLabel("Split"),
    variant: "info",
    icon: Scale,
  },
  Cancelled: {
    label: phaseLabel("Cancelled"),
    variant: "outline",
    icon: XCircle,
  },

  // Intent statuses
  Prepared: {
    label: "Chờ ký ví",
    variant: "warning",
    icon: Clock,
  },
  Submitted: {
    label: "Chờ Stellar",
    variant: "info",
    icon: RefreshCw,
  },
  Confirmed: {
    label: "Đã xác nhận",
    variant: "emerald",
    icon: CheckCircle2,
  },
  Failed: {
    label: "Thất bại",
    variant: "destructive",
    icon: XCircle,
  },
  Expired: {
    label: "Đã hết hạn",
    variant: "outline",
    icon: Clock,
  },
  RecoveryRequired: {
    label: "Cần đối soát",
    variant: "warning",
    icon: AlertTriangle,
  },

  // Shipment statuses
  Declared: {
    label: "Đã khai vận đơn",
    variant: "secondary",
    icon: FileEdit,
  },
  Accepted: {
    label: "Hãng đã nhận",
    variant: "info",
    icon: Truck,
  },
  InTransit: {
    label: "Đang vận chuyển",
    variant: "info",
    icon: Truck,
  },
  Delivered: {
    label: "Đã giao hàng",
    variant: "emerald",
    icon: CheckCircle2,
  },
  Lost: {
    label: "Thất lạc",
    variant: "destructive",
    icon: AlertTriangle,
  },
  Conflict: {
    label: "Dữ liệu mâu thuẫn",
    variant: "destructive",
    icon: AlertTriangle,
  },
  NoHandover: {
    label: "Chưa bàn giao",
    variant: "warning",
    icon: Clock,
  },

  // Legacy EscrowStatus
  DRAFT: {
    label: "Bản nháp",
    variant: "secondary",
    icon: FileEdit,
  },
  PENDING_BUYER_JOIN: {
    label: "Chờ người mua tham gia",
    variant: "info",
    icon: Clock,
  },
  AWAITING_PAYMENT: {
    label: "Chờ nạp ký quỹ",
    variant: "warning",
    icon: QrCode,
  },
  ESCROW_LOCKED: {
    label: "Đã khóa ký quỹ",
    variant: "emerald",
    icon: Lock,
  },
  SHIPPING: {
    label: "Đang vận chuyển",
    variant: "info",
    icon: Truck,
  },
  INSPECTION_72H: {
    label: "Hậu kiểm",
    variant: "accent",
    icon: Clock,
  },
  DISPUTED: {
    label: "Đang khiếu nại",
    variant: "destructive",
    icon: AlertTriangle,
  },
  ARBITRATION_REVIEW: {
    label: "Trọng tài thẩm định",
    variant: "warning",
    icon: Scale,
  },
  COMPLETED: {
    label: "Hoàn tất giải ngân",
    variant: "emerald",
    icon: CheckCircle2,
  },
  REFUNDED: {
    label: "Đã hoàn tiền",
    variant: "secondary",
    icon: RotateCcw,
  },
  CANCELLED: {
    label: "Đã hủy",
    variant: "outline",
    icon: XCircle,
  },

  // Legacy DisputeStatus
  OPEN: {
    label: "Mới mở khiếu nại",
    variant: "destructive",
    icon: AlertTriangle,
  },
  EVIDENCE_COLLECTION: {
    label: "Đang bổ sung bằng chứng",
    variant: "warning",
    icon: Clock,
  },
  UNDER_ARBITRATION: {
    label: "Trọng tài viên đang xử lý",
    variant: "warning",
    icon: Scale,
  },
  RESOLVED_BUYER_REFUND: {
    label: "Phán quyết: Hoàn người mua",
    variant: "emerald",
    icon: CheckCircle2,
  },
  RESOLVED_SELLER_RELEASE: {
    label: "Phán quyết: Trả người bán",
    variant: "emerald",
    icon: CheckCircle2,
  },
  RESOLVED_SPLIT: {
    label: "Phán quyết: Chia tỷ lệ",
    variant: "info",
    icon: Scale,
  },
  CLOSED: {
    label: "Đã đóng hồ sơ",
    variant: "secondary",
    icon: CheckCircle2,
  },
};

interface StatusBadgeProps {
  status: AnyStatus;
  showIcon?: boolean;
  className?: string;
}

export function StatusBadge({
  status,
  showIcon = true,
  className,
}: StatusBadgeProps) {
  const meta = STATUS_MAP[status] ?? {
    label: status,
    variant: "secondary" as const,
    icon: Clock,
  };
  const Icon = meta.icon;

  return (
    <Badge variant={meta.variant} className={className}>
      {showIcon && <Icon className="h-3.5 w-3.5 shrink-0" />}
      <span>{meta.label}</span>
    </Badge>
  );
}
