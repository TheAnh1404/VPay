"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Clock,
  LayoutDashboard,
  Lock,
  PlusCircle,
  ShieldCheck,
  User,
  WalletCards,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { XlmAmount } from "@/components/shared/XlmAmount";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { getUnixCountdownParts } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export function InspectionCountdownCard() {
  const [parts, setParts] = useState({
    hours: 18,
    minutes: 24,
    seconds: 45,
    expired: false,
    label: "18:24:45",
  });

  useEffect(() => {
    const deadline = Math.floor(Date.now() / 1000) + 18 * 3600 + 24 * 60 + 45;
    setParts(getUnixCountdownParts(deadline));
    const timer = setInterval(() => {
      setParts(getUnixCountdownParts(deadline));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <Card className="border-vpay-lime-ink/20 bg-surface-low/60">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <Badge variant="accent">Hậu kiểm 72 giờ</Badge>
          <Clock className="h-4 w-4 text-vpay-ink" />
        </div>
        <CardTitle className="text-base">Đồng hồ đếm ngược hậu kiểm</CardTitle>
        <CardDescription>
          Tự động tất toán trên Soroban nếu hết hạn và không có khiếu nại
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="rounded-lg border border-border bg-surface-lowest px-4 py-3 text-center">
          <div className="font-mono-tabular text-2xl font-bold tracking-wider text-vpay-ink">
            {parts.label}
          </div>
          <div className="mt-1 text-[11px] text-vpay-muted">
            Giờ : Phút : Giây còn lại
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="emerald" size="sm" className="flex-1">
            Ký release XLM
          </Button>
          <Button variant="outline" size="sm" className="flex-1">
            Mở khiếu nại
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function SorobanFundPreviewCard() {
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <Badge variant="emerald">Soroban Testnet</Badge>
          <WalletCards className="h-4 w-4 text-vpay-emerald" />
        </div>
        <CardTitle className="text-base">Thẻ ký nạp ký quỹ XLM</CardTitle>
        <CardDescription>Varial SEP-53 • Ký giao dịch fund</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        <div className="rounded-xl border border-border bg-surface-low p-3.5">
          <div className="text-vpay-muted">Số lượng XLM khóa vào hợp đồng</div>
          <XlmAmount amount="2500000000" showNetwork size="lg" className="mt-1" />
        </div>
        <div className="flex items-center justify-between rounded-md border border-border bg-surface-low px-3 py-2">
          <span className="text-vpay-muted">Phí nền tảng VPay</span>
          <span className="font-mono-tabular font-bold text-vpay-emerald">
            0 XLM (0%)
          </span>
        </div>
        <p className="text-[11px] text-vpay-muted">
          Backend chuẩn bị XDR có chữ ký điều phối viên; ví Varial ký phê duyệt
          và gửi lên Stellar Testnet.
        </p>
      </CardContent>
    </Card>
  );
}

export function FinancialEscrowCards() {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="border-vpay-emerald/25 bg-surface-lowest">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <div>
            <CardDescription>Số dư XLM đang khóa trong ký quỹ</CardDescription>
            <CardTitle className="mt-1">
              <XlmAmount amount="7430000000" showNetwork size="xl" />
            </CardTitle>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-vpay-emerald/10 text-vpay-emerald">
            <Lock className="h-5 w-5" />
          </span>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-vpay-emerald">
            <ShieldCheck className="h-3.5 w-3.5" />
            2 hợp đồng đang được bảo vệ
          </span>
          <StellarTxBadge
            hash="4c1e7d92b5a8013f6e9d2c4b7a1f5e8d3c6b9a2e4f7d1c8b5a3e9f6d2c1b4a7e"
            label="Intent"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Cơ cấu quyết toán XLM</CardTitle>
          <CardDescription>Minh bạch phí nền tảng 0% trên Testnet</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-vpay-muted">Giá trị thỏa thuận</span>
            <span className="font-mono-tabular font-semibold">250 XLM</span>
          </div>
          <div className="flex justify-between">
            <span className="text-vpay-muted">Phí nền tảng VPay (0%)</span>
            <span className="font-mono-tabular font-semibold">0 XLM</span>
          </div>
          <div className="flex justify-between border-t border-border pt-2 font-bold">
            <span>Tổng ký khóa Soroban</span>
            <span className="font-mono-tabular text-vpay-emerald">
              250 XLM
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function MobileBottomNavPreview() {
  const [active, setActive] = useState(0);
  const items = [
    { label: "Tổng quan", icon: LayoutDashboard },
    { label: "Giao dịch", icon: ArrowLeftRight },
    { label: "Tạo đơn", icon: PlusCircle },
    { label: "Khiếu nại", icon: AlertTriangle },
    { label: "Tài khoản", icon: User },
  ];

  return (
    <div className="mx-auto max-w-md overflow-hidden rounded-2xl border border-border bg-surface shadow-elevated">
      <div className="border-b border-border bg-surface-lowest px-4 py-2.5 text-xs font-semibold text-vpay-muted">
        Mô phỏng Mobile Bottom Nav (375px – 430px)
      </div>
      <div className="grid grid-cols-5 bg-surface-lowest py-1">
        {items.map((item, idx) => {
          const Icon = item.icon;
          const isActive = active === idx;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => setActive(idx)}
              className={cn(
                "flex flex-col items-center justify-center gap-1 py-1.5 text-[11px] font-medium transition-colors",
                isActive ? "font-semibold text-vpay-ink" : "text-vpay-muted"
              )}
            >
              <span
                className={cn(
                  "flex h-7 w-10 items-center justify-center rounded-full transition-colors",
                  isActive && "bg-vpay-lime text-vpay-lime-ink"
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
