"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Award,
  CheckCircle2,
  History,
  Link2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  XCircle,
  Loader2,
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useSession } from "@/components/live/session";
import {
  formatAssetFromBaseUnits,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import type { JurorProfileDTO, LiveWalletOverview } from "@/types/vpay";
import {
  DEFAULT_JURY_STAKE_MINOR,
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

export function JurorProfileCard({
  profile,
  loading,
  error,
  onRetry,
  onProfileUpdated,
}: JurorProfileCardProps) {
  const session = useSession();
  const [togglingReady, setTogglingReady] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const linkedWallets = useMemo(() => {
    const list = new Set<string>();
    if (session.user?.wallets) {
      for (const w of session.user.wallets) {
        if (w) list.add(w);
      }
    }
    if (session.user?.address) list.add(session.user.address);
    if (profile?.walletAddress) list.add(profile.walletAddress);
    return Array.from(list);
  }, [session.user?.wallets, session.user?.address, profile?.walletAddress]);

  const [selectedWallet, setSelectedWallet] = useState<string>("");
  const activeWallet =
    selectedWallet && linkedWallets.includes(selectedWallet)
      ? selectedWallet
      : linkedWallets[0] ?? "";

  const [walletOverview, setWalletOverview] =
    useState<LiveWalletOverview | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [connectingWallet, setConnectingWallet] = useState(false);
  const [enablingTrustline, setEnablingTrustline] = useState(false);

  const loadWalletOverview = useCallback(async (address: string) => {
    if (!address) {
      setWalletOverview(null);
      return;
    }
    setWalletLoading(true);
    setWalletError(null);
    try {
      const overview = await escrowService.getWallet(address);
      setWalletOverview(overview);
    } catch (err) {
      setWalletError(
        getJuryErrorMessage(
          err,
          "Không đọc được số dư ví Stellar trên mạng lưới."
        )
      );
    } finally {
      setWalletLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeWallet) {
      void loadWalletOverview(activeWallet);
    } else {
      setWalletOverview(null);
    }
  }, [activeWallet, loadWalletOverview]);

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
            {error ||
              "Vui lòng đăng nhập tài khoản email đã định danh để sử dụng tính năng Hội đồng."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" className="min-h-9" onClick={onRetry}>
            Thử lại
          </Button>
          <Button size="sm" variant="accent" className="min-h-9" asChild>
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

  const handleConnectWallet = async () => {
    setWalletError(null);
    setConnectingWallet(true);
    try {
      const addr = await session.connect();
      setSelectedWallet(addr);
      await loadWalletOverview(addr);
    } catch (err) {
      setWalletError(
        getJuryErrorMessage(err, "Không thể liên kết ví Varial (Stellar).")
      );
    } finally {
      setConnectingWallet(false);
    }
  };

  const handleEnableTrustline = async () => {
    if (!activeWallet) return;
    setWalletError(null);
    setEnablingTrustline(true);
    try {
      await escrowService.enableUsdcTrustline(
        activeWallet,
        walletOverview?.usdcIssuer
      );
      await new Promise((r) => setTimeout(r, 1500));
      await loadWalletOverview(activeWallet);
    } catch (err) {
      setWalletError(
        getJuryErrorMessage(err, "Không thể kích hoạt trustline USDC.")
      );
    } finally {
      setEnablingTrustline(false);
    }
  };

  const fixedStakeMinor = profile.fixedStakeMinor || DEFAULT_JURY_STAKE_MINOR;
  const usdcSpendableMinor =
    walletOverview?.balancesByAsset?.USDC?.spendableMinor ??
    walletOverview?.walletBalanceUsdcMinor ??
    "0";
  const trustlineReady = Boolean(
    walletOverview?.usdcTrustlineExists &&
      walletOverview?.usdcTrustlineAuthorized
  );
  const hasEnoughUsdc =
    BigInt(usdcSpendableMinor || "0") >= BigInt(fixedStakeMinor);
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

          {actionError && (
            <Alert variant="destructive" className="py-2.5">
              <AlertDescription className="text-xs">
                {actionError}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* On-chain Stellar Voting Stake Wallet Card */}
      <Card className="border-border shadow-card">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Wallet className="h-4 w-4 text-vpay-emerald" />
                Ví Stellar Cược Phán Quyết
              </CardTitle>
              <CardDescription className="mt-0.5 text-xs">
                Mức cược cố định:{" "}
                <strong className="font-mono-tabular text-vpay-ink">
                  {formatUsdcMinor(fixedStakeMinor)} / phiếu
                </strong>
              </CardDescription>
            </div>
            {activeWallet && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Làm mới số dư ví Stellar"
                className="min-h-9 min-w-9 text-xs text-vpay-muted hover:text-vpay-ink"
                disabled={walletLoading}
                onClick={() => void loadWalletOverview(activeWallet)}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${walletLoading ? "animate-spin" : ""}`}
                />
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-3.5">
          {!activeWallet ? (
            <div className="space-y-3 rounded-xl border border-dashed border-border bg-surface-low/60 p-4 text-xs">
              <p className="text-vpay-muted">
                Chưa có ví Stellar nào được liên kết. Hãy liên kết ví Varial để
                cược <strong>{formatUsdcMinor(fixedStakeMinor)}</strong> trực
                tiếp on-chain khi gửi phán quyết và tự nhận thưởng về ví.
              </p>
              <Button
                type="button"
                variant="accent"
                size="sm"
                className="min-h-9 w-full"
                disabled={connectingWallet}
                onClick={() => void handleConnectWallet()}
              >
                {connectingWallet ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Link2 className="h-4 w-4" />
                )}
                Liên kết ví Varial (Stellar)
              </Button>
            </div>
          ) : (
            <>
              {linkedWallets.length > 1 ? (
                <div className="space-y-1">
                  <Label
                    htmlFor="juror-wallet-select"
                    className="text-[11px] font-medium text-vpay-muted"
                  >
                    Ví Stellar đang liên kết
                  </Label>
                  <Select
                    value={activeWallet}
                    onValueChange={setSelectedWallet}
                  >
                    <SelectTrigger
                      id="juror-wallet-select"
                      className="min-h-9 font-mono-tabular text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {linkedWallets.map((addr) => (
                        <SelectItem
                          key={addr}
                          value={addr}
                          className="font-mono-tabular text-xs"
                        >
                          {truncateMiddle(addr, 8, 6)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-lg border border-border bg-surface-low/60 px-3 py-2 text-xs">
                  <span className="text-vpay-muted">Ví liên kết</span>
                  <code className="font-mono-tabular font-semibold text-vpay-ink">
                    {truncateMiddle(activeWallet, 8, 6)}
                  </code>
                </div>
              )}

              <div className="rounded-xl bg-primary p-4 text-white">
                <div className="text-[11px] font-medium uppercase tracking-wider text-white/70">
                  Số dư USDC khả dụng on-chain
                </div>
                <div className="mt-1 font-mono-tabular text-2xl font-bold text-vpay-lime">
                  {walletLoading && !walletOverview
                    ? "Đang kiểm tra..."
                    : formatUsdcMinor(usdcSpendableMinor)}
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-white/15 pt-2.5 text-xs">
                  <span className="flex items-center gap-1.5 text-white/75">
                    <Lock className="h-3.5 w-3.5" />
                    Cược trực tiếp lúc bỏ phiếu
                  </span>
                  <span className="font-mono-tabular font-semibold">
                    {formatUsdcMinor(fixedStakeMinor)} / phiếu
                  </span>
                </div>
              </div>

              {/* Trustline & Gas Status */}
              {walletOverview && (
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between rounded-lg border border-border bg-surface-low/50 px-3 py-2">
                    <span className="flex items-center gap-1.5 font-medium text-vpay-ink">
                      {trustlineReady ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-vpay-emerald" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-vpay-danger" />
                      )}
                      Trustline USDC
                    </span>
                    {trustlineReady ? (
                      <Badge variant="emerald">Đã sẵn sàng</Badge>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="accent"
                        className="min-h-9 px-2.5 text-xs"
                        disabled={enablingTrustline || !walletOverview.exists}
                        onClick={() => void handleEnableTrustline()}
                      >
                        {enablingTrustline ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          "Kích hoạt USDC"
                        )}
                      </Button>
                    )}
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-border bg-surface-low/50 px-3 py-2">
                    <span className="text-vpay-muted">XLM phí mạng khả dụng</span>
                    <span className="font-mono-tabular font-semibold text-vpay-ink">
                      {walletOverview.exists
                        ? formatAssetFromBaseUnits(
                            walletOverview.xlmSpendableStroops ?? "0",
                            "XLM",
                            { showUnit: true }
                          )
                        : "Ví chưa kích hoạt"}
                    </span>
                  </div>

                  {!hasEnoughUsdc && trustlineReady && (
                    <p className="text-[11px] text-amber-700">
                      Cần tối thiểu {formatUsdcMinor(fixedStakeMinor)} trong ví
                      Varial tại thời điểm bạn bấm bỏ phiếu kín.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {walletError && (
            <Alert variant="destructive" className="py-2">
              <AlertDescription className="text-xs">
                {walletError}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Reputation & On-chain Earnings Summary Card */}
      <Card className="border-border shadow-card">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Award className="h-4 w-4 text-vpay-emerald" />
              Uy tín &amp; Thu nhập on-chain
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
              <div className="text-[11px] text-vpay-muted">Thưởng (USDC)</div>
            </div>
          </div>

          <Button variant="outline" size="sm" className="min-h-9 w-full" asChild>
            <Link href={VPAY_ROUTES.APP_JURY_HISTORY}>
              <History className="h-4 w-4" />
              Xem lịch sử &amp; nhận thưởng on-chain
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
