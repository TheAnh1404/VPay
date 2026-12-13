"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  LayoutDashboard,
  Lock,
  Plus,
  ShieldCheck,
  User,
  WalletCards,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { getUnixCountdownParts } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export function InspectionCountdownCard() {
  const [demoState, setDemoState] = useState<"inspecting" | "released" | "disputed">("inspecting");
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
    <Card className="rounded-xl border-vpay-lime-ink/20 bg-surface-low/60">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <Badge
            variant={
              demoState === "released"
                ? "emerald"
                : demoState === "disputed"
                  ? "destructive"
                  : "accent"
            }
          >
            {demoState === "released"
              ? "Đã giải ngân USDC"
              : demoState === "disputed"
                ? "Đang khiếu nại"
                : "Hậu kiểm 72 giờ"}
          </Badge>
          {demoState === "released" ? (
            <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
          ) : demoState === "disputed" ? (
            <AlertTriangle className="h-4 w-4 text-vpay-danger" />
          ) : (
            <Clock className="h-4 w-4 text-vpay-ink" />
          )}
        </div>
        <CardTitle className="text-base">Đồng hồ đếm ngược hậu kiểm</CardTitle>
        <CardDescription>
          Tự động đủ điều kiện giải ngân nếu hết hạn và không có khiếu nại
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="rounded-lg border border-border bg-surface-lowest px-4 py-3 text-center">
          <div className="font-mono-tabular text-2xl font-bold tracking-wider text-vpay-ink">
            {demoState === "inspecting"
              ? parts.label
              : demoState === "released"
                ? "Hoàn tất"
                : "Đóng băng"}
          </div>
          <div className="mt-1 text-xs text-vpay-muted">
            {demoState === "inspecting"
              ? "Giờ : Phút : Giây còn lại"
              : demoState === "released"
                ? "Tiền đã chuyển tới ví người bán"
                : "Chờ bằng chứng & phân xử"}
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant={demoState === "released" ? "default" : "emerald"}
            size="sm"
            className="min-h-9 flex-1"
            onClick={() =>
              setDemoState((prev) =>
                prev === "released" ? "inspecting" : "released"
              )
            }
          >
            {demoState === "released" ? "Đặt lại" : "Giải ngân USDC"}
          </Button>
          <Button
            type="button"
            variant={demoState === "disputed" ? "destructive" : "outline"}
            size="sm"
            className="min-h-9 flex-1"
            onClick={() =>
              setDemoState((prev) =>
                prev === "disputed" ? "inspecting" : "disputed"
              )
            }
          >
            {demoState === "disputed" ? "Đóng khiếu nại" : "Mở khiếu nại"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function SorobanFundPreviewCard() {
  return (
    <Card className="rounded-xl">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <Badge variant="emerald">Stellar Testnet</Badge>
          <WalletCards className="h-4 w-4 text-vpay-emerald" />
        </div>
        <CardTitle className="text-base">Thẻ ký nạp ký quỹ USDC</CardTitle>
        <CardDescription>Khóa quỹ bảo chứng bằng ví Varial</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        <div className="rounded-xl border border-border bg-surface-low p-3.5">
          <div className="text-vpay-muted">Giá trị USDC khóa vào giao dịch</div>
          <EscrowAmount
            amount="2500000000"
            asset="USDC"
            vndAmount="6450000"
            vndLabelMode="locked"
            showNetwork
            size="lg"
            className="mt-1"
          />
        </div>
        <div className="flex items-center justify-between rounded-lg border border-border bg-surface-low px-3 py-2">
          <span className="text-vpay-muted">Phí nền tảng / Phí mạng</span>
          <span className="font-mono-tabular font-bold text-vpay-emerald">
            0% • ~0,1 XLM
          </span>
        </div>
        <p className="text-xs text-vpay-muted">
          Ví Varial xác nhận giao dịch trực tiếp; người dùng kiểm tra đầy đủ số tiền USDC và quy đổi VND trước khi ký.
        </p>
      </CardContent>
    </Card>
  );
}

export function FinancialEscrowCards() {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="rounded-xl border-vpay-emerald/25 bg-surface-lowest">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <div>
            <CardDescription>Số dư USDC đang khóa trong ký quỹ</CardDescription>
            <CardTitle className="mt-1">
              <EscrowAmount
                amount="7430000000"
                asset="USDC"
                vndAmount="19169400"
                vndLabelMode="indicative"
                showNetwork
                size="xl"
              />
            </CardTitle>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-vpay-emerald/10 text-vpay-emerald">
            <Lock className="h-5 w-5" />
          </span>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-vpay-emerald">
            <ShieldCheck className="h-3.5 w-3.5" />
            2 giao dịch đang được bảo vệ
          </span>
          <StellarTxBadge
            hash="4c1e7d92b5a8013f6e9d2c4b7a1f5e8d3c6b9a2e4f7d1c8b5a3e9f6d2c1b4a7e"
            label="Biên nhận"
          />
        </CardContent>
      </Card>

      <Card className="rounded-xl">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Cơ cấu quyết toán USDC</CardTitle>
          <CardDescription>Minh bạch phí nền tảng 0% trên Testnet</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-vpay-muted">Giá trị thỏa thuận</span>
            <span className="font-mono-tabular font-semibold">250 USDC</span>
          </div>
          <div className="flex justify-between">
            <span className="text-vpay-muted">Phí nền tảng VPay (0%)</span>
            <span className="font-mono-tabular font-semibold">0 USDC</span>
          </div>
          <div className="flex justify-between">
            <span className="text-vpay-muted">Phí mạng Stellar ước tính</span>
            <span className="font-mono-tabular text-xs font-medium text-vpay-muted">
              ~0,1 XLM / lệnh
            </span>
          </div>
          <div className="flex justify-between border-t border-border pt-2 font-bold">
            <span>Tổng khóa bảo chứng</span>
            <span className="font-mono-tabular text-vpay-emerald">
              250 USDC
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
    { label: "Tổng quan", icon: LayoutDashboard, prominent: false },
    { label: "Giao dịch", icon: ArrowLeftRight, prominent: false },
    { label: "Tạo", icon: Plus, prominent: true },
    { label: "Khiếu nại", icon: AlertTriangle, prominent: false },
    { label: "Tài khoản", icon: User, prominent: false },
  ];

  return (
    <div className="mx-auto w-full max-w-md overflow-visible rounded-xl border border-border bg-surface shadow-elevated">
      <div className="rounded-t-xl border-b border-border bg-surface-lowest px-4 py-2.5 text-xs font-semibold text-vpay-muted">
        Mô phỏng Mobile Bottom Nav (5 mục đồng bộ AppShell)
      </div>
      <div className="grid grid-cols-5 items-end rounded-b-xl bg-surface-lowest px-1 pt-2 pb-1">
        {items.map((item, idx) => {
          const Icon = item.icon;
          const isActive = active === idx;
          if (item.prominent) {
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => setActive(idx)}
                className="flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 px-1 pb-1.5 pt-1 text-[11px] font-semibold text-vpay-ink"
              >
                <span
                  className={cn(
                    "-mt-4 flex h-11 w-11 items-center justify-center rounded-full bg-vpay-lime text-vpay-lime-ink shadow-elevated ring-4 ring-surface-lowest transition-transform active:scale-95",
                    isActive && "ring-vpay-emerald/30"
                  )}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span className="leading-none">{item.label}</span>
              </button>
            );
          }

          return (
            <button
              key={item.label}
              type="button"
              onClick={() => setActive(idx)}
              className={cn(
                "flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors",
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
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
