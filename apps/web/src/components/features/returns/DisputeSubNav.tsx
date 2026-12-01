"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  ChevronRight,
  FileSearch,
  FolderLock,
  Gavel,
  MessageSquareReply,
  PackageCheck,
  RotateCcw,
  Scale,
  SendToBack,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  getDealAsset,
  getDealPrincipalMinor,
} from "@/components/features/transactions/transaction-helpers";
import { formatAssetFromBaseUnits, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { LiveOrder } from "@/types/vpay";

interface DisputeSubNavProps {
  order: LiveOrder;
  currentScreenLabel: string;
}

export function DisputeSubNav({
  order,
  currentScreenLabel,
}: DisputeSubNavProps) {
  const pathname = usePathname();
  const id = order.id;

  const navItems = [
    {
      label: "Hồ sơ chi tiết",
      href: VPAY_ROUTES.APP_DISPUTE_DETAIL(id),
      icon: FileSearch,
      exact: true,
    },
    {
      label: "Trung tâm bằng chứng",
      href: VPAY_ROUTES.APP_DISPUTE_EVIDENCE(id),
      icon: FolderLock,
    },
    {
      label: "Phản hồi hồ sơ",
      href: VPAY_ROUTES.APP_DISPUTE_RESPOND(id),
      icon: MessageSquareReply,
    },
    {
      label: "Phán quyết Trọng tài",
      href: VPAY_ROUTES.APP_DISPUTE_DECISION(id),
      icon: Gavel,
    },
    {
      label: "Lộ trình hoàn hàng",
      href: VPAY_ROUTES.APP_DISPUTE_RETURN(id),
      icon: RotateCcw,
      exact: true,
    },
    {
      label: "Gửi vận đơn hoàn",
      href: VPAY_ROUTES.APP_DISPUTE_RETURN_SUBMIT(id),
      icon: SendToBack,
    },
    {
      label: "Kiểm tra hàng hoàn",
      href: VPAY_ROUTES.APP_DISPUTE_RETURN_INSPECT(id),
      icon: PackageCheck,
    },
    {
      label: "Tái phân xử",
      href: VPAY_ROUTES.APP_DISPUTE_SECONDARY(id),
      icon: Scale,
    },
  ];

  return (
    <div className="space-y-3">
      {/* Breadcrumb & Case Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap items-center gap-1.5 text-xs text-vpay-muted">
          <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
            Tổng quan
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link href={VPAY_ROUTES.APP_DISPUTES} className="hover:text-vpay-ink">
            Khiếu nại
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link
            href={VPAY_ROUTES.APP_DISPUTE_DETAIL(id)}
            className="font-mono-tabular font-semibold text-vpay-ink hover:underline"
          >
            {truncateMiddle(order.id, 6, 4)}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-medium text-vpay-ink">
            {currentScreenLabel}
          </span>
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={VPAY_ROUTES.APP_TX_DETAIL(id)}
            className="inline-flex items-center gap-1 text-xs font-medium text-vpay-emerald hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Xem giao dịch gốc
          </Link>
          <Badge variant="outline" className="font-mono-tabular">
            {formatAssetFromBaseUnits(
              getDealPrincipalMinor(order),
              getDealAsset(order),
              { showUnit: true }
            )}
          </Badge>
          <StatusBadge status={order.phase} />
        </div>
      </div>

      {/* Horizontal Stepper / Sub-route Navigation */}
      <div className="overflow-x-auto rounded-xl border border-border bg-surface-lowest p-1.5 shadow-card">
        <div className="flex min-w-max items-center gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.exact
              ? pathname === item.href
              : pathname === item.href || pathname?.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                  active
                    ? "bg-primary text-vpay-lime shadow-sm"
                    : "text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
