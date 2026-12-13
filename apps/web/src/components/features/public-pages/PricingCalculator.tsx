"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { TechDetails } from "@/components/shared/TechDetails";
import { useLivePolicy } from "@/components/features/public-pages/policy-helper";
import { useSession } from "@/components/live/session";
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
  const { policy, live, loading, error, reload } = useLivePolicy();
  const { user } = useSession();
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
    <div className="space-y-4">
      {error && (
        <Alert variant="warning">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              Không tải được biểu phí trực tiếp từ máy chủ ({error}). Đang dùng tham số mặc định.
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9"
              disabled={loading}
              onClick={() => void reload()}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <Card className="overflow-hidden rounded-xl border-border bg-surface-lowest shadow-elevated">
        <div className="grid lg:grid-cols-12">
          <div className="min-w-0 space-y-6 p-6 sm:p-8 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-vpay-lime">
                  <Calculator className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-vpay-ink">
                    Dự toán ký quỹ {assetCode}
                  </h2>
                  <p className="text-xs text-vpay-muted">
                    Tính trước số tiền khóa và khoản giải ngân thực nhận
                  </p>
                </div>
              </div>
              <Badge variant={live ? "emerald" : "secondary"}>
                {loading ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Đang tải quy chế…
                  </>
                ) : (
                  <>
                    Quy chế v{policy.version} • {policy.network ?? "TESTNET"}
                  </>
                )}
              </Badge>
            </div>

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="escrow-calc-amount" className="text-sm font-semibold">
                  Giá trị giao dịch thỏa thuận ({assetCode})
                </Label>
                {policy.fx?.vndPerUsdc && assetCode === "USDC" && (
                  <span className="font-mono-tabular text-xs text-vpay-muted">
                    Tham khảo: 1 USDC ≈ {policy.fx.vndPerUsdc} ₫
                  </span>
                )}
              </div>

              <div className="relative">
                <Input
                  id="escrow-calc-amount"
                  inputMode="decimal"
                  value={rawAmount}
                  onChange={(e) => setRawAmount(e.target.value)}
                  placeholder="Ví dụ: 250 hoặc 125.5"
                  aria-invalid={!parsed.valid}
                  aria-describedby={!parsed.valid ? "escrow-calc-error" : undefined}
                  className={cn(
                    "font-mono-tabular h-12 pr-16 text-base font-semibold",
                    !parsed.valid && "border-vpay-danger focus-visible:ring-vpay-danger"
                  )}
                />
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-vpay-muted">
                  {assetCode}
                </span>
              </div>

              {!parsed.valid && (
                <p id="escrow-calc-error" role="alert" className="text-xs font-medium text-vpay-danger">
                  {parsed.error}
                </p>
              )}

              <div className="flex flex-wrap gap-2 pt-1" role="group" aria-label="Chọn nhanh giá trị">
                {PRESET_AMOUNTS.map((preset) => {
                  const active = rawAmount.trim() === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setRawAmount(preset.value)}
                      className={cn(
                        "min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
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
                <p className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Hậu kiểm mặc định
                </p>
                <p className="mt-1 font-mono-tabular text-sm font-bold text-vpay-ink">
                  {formatDurationVi(policy.inspection)}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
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
                VPay thu <strong>{feePercent}% phí nền tảng</strong>. Khi ký xác nhận trên ví Varial, người ký chỉ trả phí mạng Stellar (ước tính <strong>~0,1 XLM / lệnh</strong>) và giữ dự trữ <strong>0,5 XLM</strong> hoàn lại được khi bật nhận USDC lần đầu.
              </span>
            </div>

            <TechDetails summary="Chi tiết kỹ thuật đơn vị on-chain">
              Giá trị quy đổi đơn vị nhỏ nhất (10⁻⁷ {assetCode}):{" "}
              <code className="font-mono-tabular font-semibold">{parsed.minor}</code>. Khi tạo giao dịch niêm yết VND, hệ thống khóa tỷ giá trước khi ký nạp để đảm bảo đúng số tiền thỏa thuận.
            </TechDetails>
          </div>

          <div className="flex min-w-0 flex-col justify-between bg-primary p-6 text-white sm:p-8 lg:col-span-5">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-lime">
                  Tổng quan chi phí giao dịch
                </span>
                <span className="font-mono-tabular rounded-lg bg-white/10 px-2.5 py-1 text-xs font-semibold text-white">
                  Phí nền tảng {feePercent}%
                </span>
              </div>

              <div className="space-y-3 rounded-xl border border-white/10 bg-white/5 p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/75">Phí nền tảng VPay</span>
                  <span className="font-mono-tabular font-semibold text-vpay-lime">
                    0 {assetCode} (0%)
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-white/75">
                  <span>Phí mạng Stellar ước tính</span>
                  <span className="font-mono-tabular text-vpay-emerald-soft">
                    ~0,1 XLM / lệnh
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-white/75">
                  <span>Dự trữ bật nhận USDC lần đầu</span>
                  <span className="font-mono-tabular text-white">
                    0,5 XLM (hoàn lại được)
                  </span>
                </div>
              </div>

              <div className="grid gap-3">
                <div className="rounded-xl border border-white/10 bg-white/5 p-4">
                  <span className="block text-xs text-white/70">
                    Người mua khóa vào giao dịch
                  </span>
                  <EscrowAmount
                    amount={parsed.minor}
                    asset={assetCode}
                    indicativeFxRate={indicativeFxNum}
                    indicativeFxDen={indicativeFxDen}
                    size="lg"
                    tone="onDark"
                    className="mt-1"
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
                    tone="onDark"
                    className="mt-1"
                  />
                </div>
              </div>
            </div>

            <div className="mt-6 space-y-3 border-t border-white/10 pt-5">
              <div className="flex items-center gap-2 text-xs text-white/80">
                <CheckCircle2 className="h-4 w-4 text-vpay-lime" />
                <span>Không phí ẩn, không giữ khóa ví người dùng</span>
              </div>
              <Button
                variant="accent"
                className="h-auto min-h-10 w-full whitespace-normal py-2.5 text-center"
                asChild
              >
                <Link href={VPAY_ROUTES.APP_TX_NEW}>
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>
                    {user ? `Tạo giao dịch ${assetCode} ngay` : `Tạo giao dịch ${assetCode} (cần đăng nhập)`}
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
