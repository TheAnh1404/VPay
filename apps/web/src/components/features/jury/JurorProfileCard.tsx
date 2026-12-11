"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Award,
  CheckCircle2,
  History,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { parseAssetToBaseUnits } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import type { JurorProfileDTO } from "@/types/vpay";
import {
  formatUsdcMinor,
  getJuryErrorMessage,
} from "@/components/features/jury/jury-helpers";

interface JurorProfileCardProps {
  profile: JurorProfileDTO | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onProfileUpdated: (next: JurorProfileDTO) => void;
}

const STAKE_PRESETS = ["10", "20", "50", "100"] as const;

export function JurorProfileCard({
  profile,
  loading,
  error,
  onRetry,
  onProfileUpdated,
}: JurorProfileCardProps) {
  const [togglingReady, setTogglingReady] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [stakeModalMode, setStakeModalMode] = useState<
    "deposit" | "withdraw" | null
  >(null);
  const [amountInput, setAmountInput] = useState("10");
  const [submittingStake, setSubmittingStake] = useState(false);
  const [stakeError, setStakeError] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="mt-1 h-4 w-60" />
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-20 w-full rounded-lg" />
            <Skeleton className="h-9 w-full rounded-lg" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <Card className="border-vpay-danger/30">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base text-vpay-danger">
            <AlertCircle className="h-4 w-4" />
            Không tải được hồ sơ Thẩm phán
          </CardTitle>
          <CardDescription>
            {error || "Vui lòng đăng nhập tài khoản email đã định danh để sử dụng tính năng Hội đồng."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            Thử lại
          </Button>
          <Button size="sm" variant="accent" asChild>
            <Link href={VPAY_ROUTES.APP_SETTINGS}>Kiểm tra định danh</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const handleToggleReady = async (checked: boolean) => {
    setActionError(null);
    setTogglingReady(true);
    try {
      const updated = await escrowService.jury.setReady(checked);
      onProfileUpdated(updated);
    } catch (err) {
      setActionError(
        getJuryErrorMessage(err, "Không thể cập nhật trạng thái Sẵn sàng.")
      );
    } finally {
      setTogglingReady(false);
    }
  };

  const handleStakeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stakeModalMode) return;
    setStakeError(null);

    let minor: string;
    try {
      minor = parseAssetToBaseUnits(amountInput, "USDC");
      if (BigInt(minor) <= 0n) {
        setStakeError("Số tiền ký quỹ phải lớn hơn 0.");
        return;
      }
      if (
        stakeModalMode === "withdraw" &&
        BigInt(minor) > BigInt(profile.availableStakeMinor || "0")
      ) {
        setStakeError(
          "Số dư ký quỹ khả dụng không đủ. Phần đang tạm khóa theo án chưa thể rút."
        );
        return;
      }
    } catch (err) {
      setStakeError(
        err instanceof Error ? err.message : "Số tiền không hợp lệ."
      );
      return;
    }

    setSubmittingStake(true);
    try {
      const updated =
        stakeModalMode === "deposit"
          ? await escrowService.jury.depositStake(minor)
          : await escrowService.jury.withdrawStake(minor);
      onProfileUpdated(updated);
      setStakeModalMode(null);
    } catch (err) {
      setStakeError(
        getJuryErrorMessage(err, "Không thể xử lý giao dịch ký quỹ thẩm phán.")
      );
    } finally {
      setSubmittingStake(false);
    }
  };

  const hasEnoughStakeForOneCase =
    BigInt(profile.availableStakeMinor || "0") >=
    BigInt(profile.fixedStakeMinor || "0");

  const accuracyPct =
    profile.casesVoted > 0
      ? Math.round((profile.casesMajority / profile.casesVoted) * 100)
      : 100;

  return (
    <div className="space-y-4">
      {/* Eligibility & Ready Status Card */}
      <Card className="border-border shadow-card">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                Trung tâm Thẩm phán
              </CardTitle>
              <CardDescription className="mt-0.5 text-xs">
                Xét xử công tâm • Bảo vệ giao dịch VPay
              </CardDescription>
            </div>
            {profile.eligible ? (
              <Badge variant="emerald">
                <CheckCircle2 className="h-3 w-3" />
                Đủ điều kiện
              </Badge>
            ) : (
              <Badge variant="warning">
                <ShieldAlert className="h-3 w-3" />
                Chưa đủ điều kiện
              </Badge>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Anti-Sybil Verification Pills */}
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-surface-low/60 p-3 text-xs">
            <div>
              <div className="text-vpay-muted">Định danh KYC</div>
              <div className="mt-0.5 font-semibold text-vpay-ink">
                {profile.kycStatus === "VERIFIED" ? (
                  <span className="text-vpay-emerald">Đã xác minh</span>
                ) : (
                  <span className="text-amber-700">Chưa hoàn tất</span>
                )}
              </div>
            </div>
            <div>
              <div className="text-vpay-muted">Giao dịch thực</div>
              <div className="mt-0.5 font-mono-tabular font-semibold text-vpay-ink">
                {profile.completedDealsCount} đơn hoàn tất
              </div>
            </div>
          </div>

          {!profile.eligible && profile.eligibilityReasons.length > 0 && (
            <Alert variant="warning" className="py-2.5">
              <AlertDescription className="space-y-1 text-xs">
                <div className="font-semibold">Điều kiện tham gia Hội đồng:</div>
                <ul className="list-disc space-y-0.5 pl-4">
                  {profile.eligibilityReasons.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
                {profile.kycStatus !== "VERIFIED" && (
                  <Link
                    href={VPAY_ROUTES.APP_SETTINGS}
                    className="mt-1 inline-block font-semibold text-vpay-emerald underline"
                  >
                    Đi tới xác minh danh tính KYC
                  </Link>
                )}
              </AlertDescription>
            </Alert>
          )}

          {/* Ready-to-Judge Toggle */}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-lowest p-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-vpay-ink">
                Sẵn sàng nhận án ngẫu nhiên
              </div>
              <p className="text-xs text-vpay-muted">
                Hệ thống chỉ chọn ngẫu nhiên 9 người khi bạn bật trạng thái này.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {togglingReady && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-vpay-emerald" />
              )}
              <Switch
                checked={profile.isReady}
                disabled={!profile.eligible || togglingReady}
                onCheckedChange={(checked) => void handleToggleReady(checked)}
                aria-label="Bật trạng thái sẵn sàng nhận án"
              />
            </div>
          </div>

          {profile.isReady && !hasEnoughStakeForOneCase && (
            <Alert className="border-amber-500/30 bg-amber-50/70 py-2.5">
              <AlertDescription className="text-xs text-amber-900">
                Bạn cần có ít nhất{" "}
                <strong>{formatUsdcMinor(profile.fixedStakeMinor)}</strong> trong
                Số dư ký quỹ khả dụng để nhận lời mời xử án mới.
              </AlertDescription>
            </Alert>
          )}

          {actionError && (
            <Alert variant="destructive" className="py-2.5">
              <AlertDescription className="text-xs">{actionError}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Fixed Stake Wallet Card (Web2 Language) */}
      <Card className="border-border shadow-card">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Wallet className="h-4 w-4 text-vpay-emerald" />
            Ví Ký quỹ Thẩm phán
          </CardTitle>
          <CardDescription className="text-xs">
            Mức ký quỹ cố định mỗi vụ án:{" "}
            <strong className="font-mono-tabular text-vpay-ink">
              {formatUsdcMinor(profile.fixedStakeMinor)}
            </strong>
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="rounded-xl bg-primary p-4 text-white">
            <div className="text-[11px] font-medium uppercase tracking-wider text-white/70">
              Số dư ký quỹ khả dụng
            </div>
            <div className="mt-1 font-mono-tabular text-2xl font-bold text-vpay-lime">
              {formatUsdcMinor(profile.availableStakeMinor)}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-white/15 pt-2.5 text-xs">
              <span className="flex items-center gap-1.5 text-white/75">
                <Lock className="h-3.5 w-3.5" />
                Đang tạm khóa theo án
              </span>
              <span className="font-mono-tabular font-semibold">
                {formatUsdcMinor(profile.lockedStakeMinor)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={() => {
                setStakeError(null);
                setAmountInput("10");
                setStakeModalMode("deposit");
              }}
            >
              <ArrowDownLeft className="h-4 w-4" />
              Nạp ký quỹ
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={BigInt(profile.availableStakeMinor || "0") <= 0n}
              onClick={() => {
                setStakeError(null);
                setAmountInput("10");
                setStakeModalMode("withdraw");
              }}
            >
              <ArrowUpRight className="h-4 w-4" />
              Rút số dư
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Reputation & Earnings Summary Card */}
      <Card className="border-border shadow-card">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Award className="h-4 w-4 text-vpay-emerald" />
              Uy tín & Thu nhập
            </CardTitle>
            <Badge variant="secondary" className="font-mono-tabular">
              Điểm {profile.reputationScore}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg border border-border bg-surface-low/60 p-2">
              <div className="font-mono-tabular text-base font-bold text-vpay-ink">
                {profile.casesVoted}
              </div>
              <div className="text-[11px] text-vpay-muted">Án đã xử</div>
            </div>
            <div className="rounded-lg border border-border bg-surface-low/60 p-2">
              <div className="font-mono-tabular text-base font-bold text-vpay-emerald">
                {accuracyPct}%
              </div>
              <div className="text-[11px] text-vpay-muted">Đồng thuận</div>
            </div>
            <div className="rounded-lg border border-border bg-surface-low/60 p-2">
              <div className="font-mono-tabular text-base font-bold text-vpay-ink">
                {formatUsdcMinor(profile.totalEarnedMinor).replace(" USDC", "")}
              </div>
              <div className="text-[11px] text-vpay-muted">Thù lao (USDC)</div>
            </div>
          </div>

          <Button variant="outline" size="sm" className="w-full" asChild>
            <Link href={VPAY_ROUTES.APP_JURY_HISTORY}>
              <History className="h-4 w-4" />
              Xem lịch sử phán quyết & thu nhập
            </Link>
          </Button>
        </CardContent>
      </Card>

      {/* Deposit / Withdraw Stake Modal */}
      <Dialog
        open={stakeModalMode !== null}
        onOpenChange={(open) => {
          if (!open) setStakeModalMode(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {stakeModalMode === "deposit"
                ? "Nạp tiền vào Số dư ký quỹ Thẩm phán"
                : "Rút tiền từ Số dư ký quỹ khả dụng"}
            </DialogTitle>
            <DialogDescription>
              {stakeModalMode === "deposit"
                ? "Khoản ký quỹ này bảo đảm trách nhiệm xét xử công tâm. Tiền được hoàn lại đầy đủ khi bạn bỏ phiếu đúng hạn theo đa số."
                : `Số dư khả dụng hiện tại: ${formatUsdcMinor(profile.availableStakeMinor)}. Khoản đang tạm khóa trong các án đang xét xử sẽ được giữ đến khi có phán quyết.`}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleStakeSubmit(e)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="stake-amount-input">Số tiền (USDC)</Label>
              <Input
                id="stake-amount-input"
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="Ví dụ: 10"
                className="font-mono-tabular"
              />
              <div className="flex flex-wrap gap-1.5">
                {STAKE_PRESETS.map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    size="sm"
                    variant={amountInput === preset ? "default" : "outline"}
                    className="h-7 px-2.5 text-xs font-mono-tabular"
                    onClick={() => setAmountInput(preset)}
                  >
                    {preset} USDC
                  </Button>
                ))}
              </div>
            </div>

            {stakeError && (
              <Alert variant="destructive" className="py-2">
                <AlertDescription className="text-xs">{stakeError}</AlertDescription>
              </Alert>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setStakeModalMode(null)}
                disabled={submittingStake}
              >
                Hủy
              </Button>
              <Button type="submit" variant="accent" disabled={submittingStake}>
                {submittingStake && <Loader2 className="h-4 w-4 animate-spin" />}
                {stakeModalMode === "deposit"
                  ? "Xác nhận nạp ký quỹ"
                  : "Xác nhận rút số dư"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
