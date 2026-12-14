"use client";

import React from "react";
import Link from "next/link";
import {
  Inbox,
  AlertOctagon,
  WifiOff,
  TimerOff,
  ShieldAlert,
  SearchX,
  RefreshCw,
  ArrowLeft,
  Loader2,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { VPAY_ROUTES } from "@/lib/routes";
import type { StateDisplayVariant } from "@/types/vpay";
import { cn } from "@/lib/utils";

export interface StateDisplayProps {
  variant: StateDisplayVariant;
  title?: string;
  description?: string;
  codeLabel?: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  secondaryActionHref?: string;
  onSecondaryAction?: () => void;
  compact?: boolean;
  headingAs?: "h1" | "h2" | "h3";
  children?: React.ReactNode;
  className?: string;
}

type NormalizedVariant =
  | "empty"
  | "error"
  | "setup"
  | "loading"
  | "offline"
  | "expired"
  | "forbidden"
  | "not_found";

function normalizeVariant(v: StateDisplayVariant): NormalizedVariant {
  if (v === "403") return "forbidden";
  if (v === "404") return "not_found";
  return v;
}

const PRESET_MAP: Record<
  NormalizedVariant,
  {
    title: string;
    description: string;
    codeLabel: string;
    badgeVariant: "secondary" | "destructive" | "warning" | "info" | "outline";
    icon: React.ComponentType<{ className?: string }>;
    iconWrapperClass: string;
    defaultActionLabel?: string;
    defaultActionHref?: string;
  }
> = {
  empty: {
    title: "Chưa có dữ liệu giao dịch phù hợp",
    description:
      "Danh sách hiện đang trống hoặc không có kết quả khớp với bộ lọc bạn đang chọn. Hãy tạo giao dịch ký quỹ mới hoặc đặt lại bộ lọc.",
    codeLabel: "TRẠNG THÁI TRỐNG",
    badgeVariant: "secondary",
    icon: Inbox,
    iconWrapperClass: "bg-surface-low text-vpay-ink border-border",
    defaultActionLabel: "Tạo giao dịch ký quỹ mới",
    defaultActionHref: VPAY_ROUTES.APP_TX_NEW,
  },
  error: {
    title: "Không thể tải dữ liệu đối soát",
    description:
      "Kết nối tới máy chủ xử lý ký quỹ hoặc nút mạng Stellar Testnet đang gặp gián đoạn tạm thời. Tài sản trong hợp đồng Soroban vẫn an toàn.",
    codeLabel: "LỖI HỆ THỐNG • 500",
    badgeVariant: "destructive",
    icon: AlertOctagon,
    iconWrapperClass:
      "bg-vpay-danger-soft text-vpay-danger border-vpay-danger/30",
    defaultActionLabel: "Thử tải lại",
  },
  setup: {
    title: "Chưa kích hoạt hợp đồng ký quỹ",
    description:
      "Máy chủ VPay đang hoạt động nhưng chưa cấu hình hợp đồng Soroban ở trạng thái active cho giao dịch mới.",
    codeLabel: "CHƯA CẤU HÌNH HỢP ĐỒNG",
    badgeVariant: "warning",
    icon: SlidersHorizontal,
    iconWrapperClass: "bg-amber-50 text-amber-800 border-amber-500/30",
    defaultActionLabel: "Mở Trợ giúp Testnet",
    defaultActionHref: VPAY_ROUTES.TESTNET,
  },
  loading: {
    title: "Đang đồng bộ dữ liệu ký quỹ...",
    description:
      "Hệ thống đang đối soát trạng thái giao dịch và sổ cái Soroban trên Stellar Testnet.",
    codeLabel: "ĐANG TẢI",
    badgeVariant: "info",
    icon: Loader2,
    iconWrapperClass: "bg-surface-low text-vpay-emerald border-border",
  },
  offline: {
    title: "Mất kết nối mạng Internet",
    description:
      "Thiết bị của bạn hiện đang ngoại tuyến. Vui lòng kiểm tra kết nối mạng để tiếp tục ký giao dịch Varial hoặc đối soát Stellar.",
    codeLabel: "OFFLINE",
    badgeVariant: "warning",
    icon: WifiOff,
    iconWrapperClass: "bg-amber-50 text-amber-800 border-amber-500/30",
    defaultActionLabel: "Kiểm tra lại kết nối",
  },
  expired: {
    title: "Phiên hoặc liên kết mời đã hết hạn",
    description:
      "Thời hạn giữ chỗ, phiên ký giao dịch hoặc liên kết mời tham gia đã hết hiệu lực. Hãy yêu cầu người bán cấp lại lời mời mới.",
    codeLabel: "HẾT HẠN PHIÊN",
    badgeVariant: "warning",
    icon: TimerOff,
    iconWrapperClass: "bg-amber-50 text-amber-800 border-amber-500/30",
    defaultActionLabel: "Quay về Bảng điều khiển",
    defaultActionHref: VPAY_ROUTES.APP_DASHBOARD,
  },
  forbidden: {
    title: "Không có quyền truy cập hồ sơ này",
    description:
      "Ví Varial hiện tại không thuộc danh sách Người mua, Người bán, Người phân xử được giao hoặc Quản trị viên của giao dịch ký quỹ này.",
    codeLabel: "LỖI 403 • TRUY CẬP BỊ TỪ CHỐI",
    badgeVariant: "destructive",
    icon: ShieldAlert,
    iconWrapperClass:
      "bg-vpay-danger-soft text-vpay-danger border-vpay-danger/30",
    defaultActionLabel: "Về trang Tổng quan",
    defaultActionHref: VPAY_ROUTES.APP_DASHBOARD,
  },
  not_found: {
    title: "Không tìm thấy giao dịch hoặc trang yêu cầu",
    description:
      "Mã giao dịch bạn nhập không tồn tại, liên kết mời đã đổi hoặc đường dẫn không đúng. Kiểm tra lại mã và thử lại.",
    codeLabel: "LỖI 404 • KHÔNG TÌM THẤY",
    badgeVariant: "outline",
    icon: SearchX,
    iconWrapperClass: "bg-surface-low text-vpay-ink border-border",
    defaultActionLabel: "Về trang chủ VPay",
    defaultActionHref: VPAY_ROUTES.HOME,
  },
};

export function StateDisplay({
  variant,
  title,
  description,
  codeLabel,
  actionLabel,
  actionHref,
  onAction,
  secondaryActionLabel,
  secondaryActionHref,
  onSecondaryAction,
  compact = false,
  headingAs = "h3",
  children,
  className,
}: StateDisplayProps) {
  const normalized = normalizeVariant(variant);
  const preset = PRESET_MAP[normalized];
  const Icon = preset.icon;
  const HeadingTag = headingAs;

  if (normalized === "loading") {
    return (
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "rounded-xl border border-border bg-surface-lowest p-5 shadow-card sm:p-6",
          className
        )}
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-surface-low text-vpay-emerald">
            <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" />
          </div>
          <div>
            <p className="text-sm font-semibold text-vpay-ink">
              {title ?? preset.title}
            </p>
            <p className="text-xs text-vpay-muted">
              {description ?? preset.description}
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      </div>
    );
  }

  const isContextualEmpty =
    normalized === "empty" &&
    (title !== undefined || description !== undefined) &&
    actionLabel === undefined &&
    actionHref === undefined &&
    onAction === undefined;

  const resolvedActionLabel =
    actionLabel === ""
      ? undefined
      : actionLabel ?? (isContextualEmpty ? undefined : preset.defaultActionLabel);
  const resolvedActionHref =
    actionHref ?? (isContextualEmpty ? undefined : preset.defaultActionHref);

  const canRenderPrimaryAction =
    Boolean(resolvedActionLabel) && (Boolean(onAction) || Boolean(resolvedActionHref));

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-border bg-surface-lowest text-center shadow-card",
        compact ? "px-5 py-8" : "px-6 py-12 sm:px-10",
        className
      )}
    >
      <div
        className={cn(
          "flex h-14 w-14 items-center justify-center rounded-xl border",
          preset.iconWrapperClass
        )}
      >
        <Icon className="h-7 w-7" />
      </div>

      <Badge
        variant={preset.badgeVariant}
        className="mt-4 font-mono-tabular text-[11px]"
      >
        {codeLabel ?? preset.codeLabel}
      </Badge>

      <HeadingTag className="mt-3 w-full max-w-md break-words text-lg font-bold tracking-tight text-vpay-ink">
        {title ?? preset.title}
      </HeadingTag>

      <p className="mt-1.5 w-full max-w-lg break-words text-sm leading-relaxed text-vpay-muted">
        {description ?? preset.description}
      </p>

      {children ? <div className="mt-4 w-full max-w-md text-left">{children}</div> : null}

      {(canRenderPrimaryAction || secondaryActionLabel) && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {canRenderPrimaryAction &&
            (onAction ? (
              <Button type="button" variant="default" onClick={onAction}>
                {normalized === "error" || normalized === "offline" || normalized === "setup" ? (
                  <RefreshCw className="h-4 w-4" />
                ) : null}
                {resolvedActionLabel}
              </Button>
            ) : resolvedActionHref ? (
              <Button variant="default" asChild>
                <Link href={resolvedActionHref}>{resolvedActionLabel}</Link>
              </Button>
            ) : null)}

          {secondaryActionLabel &&
            (onSecondaryAction ? (
              <Button
                type="button"
                variant="outline"
                onClick={onSecondaryAction}
              >
                <ArrowLeft className="h-4 w-4" />
                {secondaryActionLabel}
              </Button>
            ) : secondaryActionHref ? (
              <Button variant="outline" asChild>
                <Link href={secondaryActionHref}>
                  <ArrowLeft className="h-4 w-4" />
                  {secondaryActionLabel}
                </Link>
              </Button>
            ) : null)}
        </div>
      )}
    </div>
  );
}
