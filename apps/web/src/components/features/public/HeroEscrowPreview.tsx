"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  Lock,
  ShieldCheck,
  Sparkles,
  Ticket,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { formatDurationVi } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";

const INITIAL_SECONDS = 71 * 3600 + 42 * 60 + 18;
const PREVIEW_TX_HASH =
  "7e2a1b3c4d5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef";

function formatTimer(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}h ${pad(m)}m ${pad(s)}s`;
}

export function HeroEscrowPreview({
  inspectionSeconds = 259200,
}: {
  inspectionSeconds?: number;
}) {
  const [secondsLeft, setSecondsLeft] = useState(INITIAL_SECONDS);
  const [previewConfirmed, setPreviewConfirmed] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const currentStep = previewConfirmed ? 4 : 3;
  const inspectionLabel = formatDurationVi(inspectionSeconds);

  return (
    <div className="relative">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 sm:mb-0 sm:block">
        <div className="z-20 inline-flex items-center gap-2 rounded-xl border border-border bg-surface-lowest px-3 py-2 shadow-card sm:absolute sm:-left-4 sm:-top-5">
          <StellarTxBadge
            hash={PREVIEW_TX_HASH}
            label="Testnet"
            className="border-0 bg-transparent p-0"
          />
        </div>

        <div className="z-20 hidden items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-primary-foreground shadow-elevated sm:absolute sm:-bottom-4 sm:-right-3 sm:inline-flex">
          <ShieldCheck className="h-4 w-4 text-vpay-lime" />
          <span className="text-xs font-semibold">
            Circle USDC • Phí nền tảng 0%
          </span>
        </div>
      </div>

      <Card className="relative overflow-hidden rounded-2xl border-border/90 bg-surface-lowest shadow-elevated">
        <CardContent className="space-y-4 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                Hợp đồng ký quỹ mẫu
              </span>
              <p className="font-mono-tabular text-sm font-bold text-vpay-ink">
                #DEAL-SOROBAN-01
              </p>
            </div>
            <StatusBadge
              status={previewConfirmed ? "Released" : "Inspecting"}
            />
          </div>

          <div className="flex items-center gap-3.5 rounded-xl border border-border/70 bg-surface-low p-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-primary text-vpay-lime shadow-sm">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-vpay-ink">
                MacBook Pro 14 M3 Pro (Fullbox)
              </p>
              <p className="mt-0.5 truncate font-mono-tabular text-xs text-vpay-muted">
                Email / Varial • Định giá VND → USDC • Stellar Testnet
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 py-1">
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                Giá trị USDC khóa trên Soroban
              </span>
              <EscrowAmount
                amount="9800000000"
                asset="USDC"
                vndAmount="25000000"
                vndLabelMode="locked"
                showNetwork
                size="lg"
              />
            </div>
            <Badge variant={previewConfirmed ? "emerald" : "accent"}>
              {previewConfirmed ? (
                <>
                  <CheckCircle2 className="h-3 w-3" />
                  Đã giải ngân
                </>
              ) : (
                <>
                  <Lock className="h-3 w-3" />
                  Đang khóa an toàn
                </>
              )}
            </Badge>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-vpay-muted">Tiến trình giao dịch</span>
              <span className="text-vpay-emerald">Bước {currentStep} / 4</span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[1, 2, 3, 4].map((step) => {
                const isDone = step < currentStep || previewConfirmed;
                const isCurrent = step === currentStep && !previewConfirmed;
                return (
                  <div
                    key={step}
                    className={
                      isDone
                        ? "h-2 rounded-full bg-vpay-emerald transition-colors"
                        : isCurrent
                          ? "h-2 animate-pulse rounded-full bg-vpay-lime-container"
                          : "h-2 rounded-full bg-surface-container-high"
                    }
                  />
                );
              })}
            </div>

            <div className="flex items-start gap-3 rounded-xl bg-surface-low p-3">
              <div
                className={
                  previewConfirmed
                    ? "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-vpay-emerald text-white"
                    : "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-vpay-lime text-vpay-lime-ink"
                }
              >
                {previewConfirmed ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <Clock className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-vpay-ink">
                  {previewConfirmed
                    ? "Người mua đã ký giải ngân USDC"
                    : `Đang trong cửa sổ hậu kiểm (${inspectionLabel})`}
                </p>
                <p className="mt-0.5 text-xs text-vpay-muted">
                  {previewConfirmed
                    ? "Hợp đồng Soroban đã quyết toán 100% Circle USDC về ví người bán."
                    : "Người mua kiểm tra hàng trước khi xác nhận giải ngân. Còn lại:"}
                </p>
                {!previewConfirmed && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className="font-mono-tabular rounded border border-border bg-surface-lowest px-2 py-0.5 text-xs font-bold text-vpay-ink">
                      {formatTimer(secondsLeft)}
                    </span>
                    <span className="text-[11px] text-vpay-muted">
                      Phí nền tảng: 0 USDC
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
            <Button variant="secondary" size="sm" className="flex-1" asChild>
              <Link href={VPAY_ROUTES.JOIN_ROOT}>
                <Ticket className="h-3.5 w-3.5" />
                Nhập mã mời
              </Link>
            </Button>
            <Button
              type="button"
              variant={previewConfirmed ? "emerald" : "default"}
              size="sm"
              className="flex-1"
              onClick={() => setPreviewConfirmed((prev) => !prev)}
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-vpay-lime" />
              {previewConfirmed ? "Đặt lại mô phỏng" : "Mô phỏng giải ngân USDC"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
