"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Award,
  CheckCircle2,
  History,
  Link2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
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
import { useSession } from "@/components/live/session";
import {
  formatAssetFromBaseUnits,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import type { JurorProfileDTO, LiveWalletOverview } from "@/types/vpay";
import { getJuryErrorMessage } from "@/components/features/jury/jury-helpers";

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
}: JurorProfileCardProps) {
  const session = useSession();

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
          "Không đọc được thông tin ví Stellar trên mạng lưới."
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
            Không tải được hồ sơ Trọng tài
          </CardTitle>
          <CardDescription>
            {error ||
              "Vui lòng đăng nhập tài khoản để tham gia bỏ phiếu trên hợp đồng."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" className="min-h-9" onClick={onRetry}>
            Thử lại
          </Button>
          <Button size="sm" variant="accent" className="min-h-9" asChild>
            <Link href={VPAY_ROUTES.APP_SETTINGS}>Kiểm tra tài khoản</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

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

  const accuracyPct =
    profile.casesVoted > 0
      ? Math.round((profile.casesMajority / profile.casesVoted) * 100)
      : 100;

  return (
    <div className="space-y-4">
      {/* Arbitrator Eligibility Card */}
      <Card className="border-border shadow-card">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                Trung tâm Trọng tài
              </CardTitle>
              <CardDescription className="mt-0.5 text-xs">
                Không giới hạn số lượng • Không cược tiền (0 USDC)
              </CardDescription>
            </div>
            {profile.eligible ? (
              <Badge variant="emerald">
                <CheckCircle2 className="h-3 w-3" />
                Có thể bỏ phiếu
              </Badge>
            ) : (
              <Badge variant="warning">
                <ShieldAlert className="h-3 w-3" />
                Đang hạn chế
              </Badge>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          <div className="rounded-lg border border-vpay-emerald/25 bg-vpay-emerald/5 p-3 text-xs text-vpay-emerald-deep">
            Trừ người bán và người mua của giao dịch khiếu nại, mọi tài khoản
            không bị hạn chế đều có thể xem hồ sơ và ký xác nhận hợp đồng để
            bỏ phiếu trong 3 ngày.
          </div>

          {!profile.eligible && profile.eligibilityReasons.length > 0 && (
            <Alert variant="warning" className="py-2.5">
              <AlertDescription className="space-y-1 text-xs">
                <ul className="list-disc space-y-0.5 pl-4">
                  {profile.eligibilityReasons.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Stellar Signing Wallet Card (No USDC stake required) */}
      <Card className="border-border shadow-card">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Wallet className="h-4 w-4 text-vpay-emerald" />
                Ví Stellar Ký Hợp Đồng Vote
              </CardTitle>
              <CardDescription className="mt-0.5 text-xs">
                Không cược tiền • Chỉ cần ví đã kích hoạt để ký xác nhận
              </CardDescription>
            </div>
            {activeWallet && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Làm mới thông tin ví Stellar"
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
                ký xác nhận phiếu bầu trực tiếp lên hợp đồng Soroban (0 USDC cược).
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
                  <span className="text-vpay-muted">Ví ký hợp đồng</span>
                  <code className="font-mono-tabular font-semibold text-vpay-ink">
                    {truncateMiddle(activeWallet, 8, 6)}
                  </code>
                </div>
              )}

              {walletOverview && (
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between rounded-lg border border-border bg-surface-low/50 px-3 py-2">
                    <span className="text-vpay-muted">Cược khi bỏ phiếu</span>
                    <Badge variant="emerald">0 USDC (Không cược tiền)</Badge>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-border bg-surface-low/50 px-3 py-2">
                    <span className="text-vpay-muted">XLM phí mạng khả dụng</span>
                    <span className="font-mono-tabular font-semibold text-vpay-ink">
                      {walletLoading
                        ? "Đang kiểm tra..."
                        : walletOverview.exists
                          ? formatAssetFromBaseUnits(
                              walletOverview.xlmSpendableStroops ?? "0",
                              "XLM",
                              { showUnit: true }
                            )
                          : "Ví chưa kích hoạt"}
                    </span>
                  </div>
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

      {/* Reputation Summary Card */}
      <Card className="border-border shadow-card">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Award className="h-4 w-4 text-vpay-emerald" />
              Uy tín Trọng tài
            </CardTitle>
            <Badge variant="secondary" className="font-mono-tabular">
              Điểm {profile.reputationScore}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded-lg border border-border bg-surface-low/60 p-2">
              <div className="font-mono-tabular text-base font-bold text-vpay-ink">
                {profile.casesVoted}
              </div>
              <div className="text-[11px] text-vpay-muted">Hồ sơ đã vote</div>
            </div>
            <div className="rounded-lg border border-border bg-surface-low/60 p-2">
              <div className="font-mono-tabular text-base font-bold text-vpay-emerald">
                {accuracyPct}%
              </div>
              <div className="text-[11px] text-vpay-muted">Đồng thuận</div>
            </div>
          </div>

          <Button variant="outline" size="sm" className="min-h-9 w-full" asChild>
            <Link href={VPAY_ROUTES.APP_JURY_HISTORY}>
              <History className="h-4 w-4" />
              Xem lịch sử bỏ phiếu on-chain
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
