"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Calculator, CheckCircle2, Info, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { useLivePolicy } from "@/components/features/public-pages/policy-helper";
import { formatDurationVi, parseAssetToBaseUnits } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

const PRESET_AMOUNTS = [
  { label: "50", value: "50" },
  { label: "250", value: "250" },
  { label: "1.000", value: "1000" },
  { label: "5.000", value: "5000" },
];

export function PricingCalculator() {
  const { policy, live } = useLivePolicy();
  const assetCode = (policy.asset || "USDC").toUpperCase();
  const [rawAmount, setRawAmount] = useState("250");

  const parsed = useMemo(() => {
    const normalized = rawAmount.trim().replace(",", ".");
    if (!normalized) {
      return { minor: "0", valid: true, error: "" };
    }
    try {
      const minor = parseAssetToBaseUnits(normalized, assetCode);
      return { minor, valid: true, error: "" };
    } catch (err) {
      return {
        minor: "0",
        valid: false,
        error:
          err instanceof Error ? err.message : `Số ${assetCode} không hợp lệ`,
      };
    }
  }, [rawAmount, assetCode]);

  const feePercent = policy.fee ?? "0";
  const indicativeFxNum =
    assetCode === "USDC" && policy.fx?.vndPerUsdc
      ? policy.fx.fxRateNum || policy.fx.vndPerUsdc.replace(/[^\d]/g, "")
      : null;
  const indicativeFxDen =
    assetCode === "USDC" && policy.fx?.fxRateNum
      ? policy.fx.fxRateDen || "1"
      : "1";

  return (
    <Card className="overflow-hidden rounded-2xl border-border bg-surface-lowest shadow-elevated">
      <div className="grid lg:grid-cols-12">
        <div className="space-y-6 p-6 sm:p-8 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-vpay-lime">
                <Calculator className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-vpay-ink">
                  Dự toán ký quỹ {assetCode} (Stellar Testnet)
                </h3>
                <p className="text-xs text-vpay-muted">
                  Tính chính xác 7 chữ số thập phân (10⁻⁷) và phần giải ngân on-chain
                </p>
              </div>
            </div>
            <Badge variant={live ? "emerald" : "secondary"}>
              Policy v{policy.version} • {policy.network ?? "TESTNET"}
            </Badge>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="escrow-xlm-amount" className="text-sm font-semibold">
                Giá trị giao dịch thỏa thuận ({assetCode})
              </Label>
              <span className="font-mono-tabular text-xs text-vpay-muted">
                1 {assetCode} = 10.000.000 đơn vị nhỏ nhất
              </span>
            </div>

            <div className="relative">
              <Input
                id="escrow-xlm-amount"
                inputMode="decimal"
                value={rawAmount}
                onChange={(e) => setRawAmount(e.target.value)}
                placeholder="Ví dụ: 250 hoặc 125.5"
                className="font-mono-tabular h-12 pr-16 text-base font-semibold"
              />
              <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-vpay-muted">
                {assetCode}
              </span>
            </div>

            {!parsed.valid && (
              <p className="text-xs font-medium text-vpay-danger">
                {parsed.error}
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {PRESET_AMOUNTS.map((preset) => {
                const active = rawAmount.trim() === preset.value;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setRawAmount(preset.value)}
                    className={cn(
                      "rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                      active
                        ? "border-primary bg-primary text-white"
                        : "border-border bg-surface-low text-vpay-ink hover:bg-surface-container"
                    )}
                  >
                    {preset.label} {assetCode}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 rounded-xl border border-border bg-surface-low/70 p-4 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                Hậu kiểm mặc định
              </p>
              <p className="mt-1 font-mono-tabular text-sm font-bold text-vpay-ink">
                {formatDurationVi(policy.inspection)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                Hạn gửi hàng / Trả hàng
              </p>
              <p className="mt-1 font-mono-tabular text-sm font-bold text-vpay-ink">
                {formatDurationVi(policy.ship_window)} /{" "}
                {formatDurationVi(policy.return_window)}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-vpay-emerald/25 bg-vpay-emerald/10 p-4 text-xs leading-relaxed text-vpay-emerald-deep">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
            <span>
              Mọi lệnh Soroban (<code>fund</code>, <code>release</code>,{" "}
              <code>dispute</code>, <code>request_cancel</code>) chỉ mất phí
              gas mạng Stellar Testnet (hiển thị ngay trong cửa sổ ký Varial).
              VPay thu <strong>{feePercent}% phí nền tảng</strong>.
            </span>
          </div>
        </div>

        <div className="flex flex-col justify-between bg-primary p-6 text-white sm:p-8 lg:col-span-5">
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-lime">
                Dự toán trên sổ cái Soroban
              </span>
              <span className="font-mono-tabular rounded-md bg-white/10 px-2.5 py-1 text-xs font-semibold text-white">
                Phí nền tảng {feePercent}%
              </span>
            </div>

            <div className="space-y-3 rounded-xl border border-white/10 bg-white/5 p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-white/75">Đơn vị on-chain (10⁻⁷)</span>
                <span className="font-mono-tabular text-xs font-semibold text-white">
                  {parsed.minor}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-white/75">Phí nền tảng VPay</span>
                <span className="font-mono-tabular font-semibold text-vpay-lime">
                  0 {assetCode} (0%)
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-white/70">
                <span>Phí mạng Stellar (gas)</span>
                <span className="font-mono-tabular text-vpay-emerald-soft">
                  ~0,01 XLM / lệnh ký
                </span>
              </div>
            </div>

            <div className="grid gap-3">
              <div className="rounded-xl border border-white/10 bg-white/5 p-4">
                <span className="block text-xs text-white/70">
                  Người mua ký khóa vào Escrow Contract
                </span>
                <EscrowAmount
                  amount={parsed.minor}
                  asset={assetCode}
                  indicativeFxRate={indicativeFxNum}
                  indicativeFxDen={indicativeFxDen}
                  size="lg"
                  className="mt-1 [&>span]:text-white"
                />
              </div>

              <div className="rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/15 p-4">
                <span className="block text-xs text-vpay-emerald-soft">
                  Người bán nhận khi hoàn tất (100%)
                </span>
                <EscrowAmount
                  amount={parsed.minor}
                  asset={assetCode}
                  indicativeFxRate={indicativeFxNum}
                  indicativeFxDen={indicativeFxDen}
                  size="lg"
                  className="mt-1 [&>span]:text-white"
                />
              </div>
            </div>
          </div>

          <div className="mt-6 space-y-3 border-t border-white/10 pt-5">
            <div className="flex items-center gap-2 text-xs text-white/80">
              <CheckCircle2 className="h-4 w-4 text-vpay-lime" />
              <span>Không giữ quỹ ngoài chuỗi, minh bạch 100% trên Testnet</span>
            </div>
            <Button variant="accent" className="w-full" asChild>
              <Link href={VPAY_ROUTES.APP_TX_NEW}>
                <ShieldCheck className="h-4 w-4" />
                Tạo giao dịch {assetCode} ngay
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
