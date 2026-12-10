import type { ComponentType } from "react";
import {
  AlertTriangle,
  Bell,
  Clock,
  Landmark,
  ShieldAlert,
  ShieldCheck,
  Truck,
} from "lucide-react";
import type {
  NotificationCategory,
  NotificationPriority,
} from "@/types/vpay";

export interface CategoryMeta {
  label: string;
  shortLabel: string;
  icon: ComponentType<{ className?: string }>;
  iconBgClass: string;
  badgeVariant: "emerald" | "warning" | "destructive" | "info" | "secondary" | "outline";
}

export const NOTIFICATION_CATEGORY_META: Record<
  NotificationCategory,
  CategoryMeta
> = {
  ESCROW: {
    label: "Giao dịch & Ký quỹ",
    shortLabel: "Ký quỹ",
    icon: ShieldCheck,
    iconBgClass: "bg-vpay-emerald/10 text-vpay-emerald",
    badgeVariant: "emerald",
  },
  SHIPPING: {
    label: "Vận chuyển & Giao nhận",
    shortLabel: "Vận chuyển",
    icon: Truck,
    iconBgClass: "bg-amber-500/10 text-amber-700",
    badgeVariant: "warning",
  },
  DISPUTE: {
    label: "Khiếu nại & Phân xử",
    shortLabel: "Khiếu nại",
    icon: AlertTriangle,
    iconBgClass: "bg-vpay-danger/10 text-vpay-danger",
    badgeVariant: "destructive",
  },
  FINANCE: {
    label: "Ví & Sổ cái Soroban",
    shortLabel: "Tài chính",
    icon: Landmark,
    iconBgClass: "bg-sky-500/10 text-sky-700",
    badgeVariant: "info",
  },
  SECURITY: {
    label: "Bảo mật & Tài khoản",
    shortLabel: "Bảo mật",
    icon: ShieldAlert,
    iconBgClass: "bg-vpay-danger/10 text-vpay-danger",
    badgeVariant: "destructive",
  },
  SYSTEM: {
    label: "Hệ thống & Hỗ trợ",
    shortLabel: "Hệ thống",
    icon: Bell,
    iconBgClass: "bg-surface-container text-vpay-ink",
    badgeVariant: "secondary",
  },
};

export function getCategoryMeta(category: string): CategoryMeta {
  return (
    NOTIFICATION_CATEGORY_META[category as NotificationCategory] ??
    NOTIFICATION_CATEGORY_META.SYSTEM
  );
}

export const PRIORITY_LABELS: Record<NotificationPriority, string> = {
  NORMAL: "Thông thường",
  HIGH: "Quan trọng",
  URGENT: "Khẩn cấp",
};

export function getNotificationIcon(category: string, kind?: string) {
  if (kind === "DeadlineReminder") {
    return {
      icon: Clock,
      iconBgClass: "bg-amber-500/15 text-amber-800",
    };
  }
  const meta = getCategoryMeta(category);
  return {
    icon: meta.icon,
    iconBgClass: meta.iconBgClass,
  };
}
