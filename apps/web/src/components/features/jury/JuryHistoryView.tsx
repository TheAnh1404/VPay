"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Coins,
  History,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Wallet,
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
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import {
  ResponsiveTable,
  type ResponsiveTableColumn,
} from "@/components/shared/ResponsiveTable";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { useSession } from "@/components/live/session";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { cn } from "@/lib/utils";
import { escrowService } from "@/services/escrow.service";
import type { JurorProfileDTO, JuryHistoryItemDTO } from "@/types/vpay";
import {
  DEFAULT_JURY_STAKE_MINOR,
  formatUsdcMinor,
  getAssignmentStatusMeta,
  getClaimStatusMeta,
  getJuryErrorMessage,
  getSideLabel,
} from "@/components/features/jury/jury-helpers";

function HistorySkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <Card key={i}>
            <CardContent className="space-y-2 pt-5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-8 w-36" />
              <Skeleton className="h-3 w-24" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardContent className="space-y-3 pt-6">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-40 w-full" />
        </CardContent>
      </Card>
    </div>
  );
}

export function JuryHistoryView() {
  const session = useSession();
  const { pushToast } = useToast();
  const [profile, setProfile] = useState<JurorProfileDTO | null>(null);
  const [history, setHistory] = useState<JuryHistoryItemDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Claim confirmation modal state
  const [claimTargetItem, setClaimTargetItem] =
    useState<JuryHistoryItemDTO | null>(null);
  const [claimWallet, setClaimWallet] = useState<string>("");
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const [prof, hist] = await Promise.all([
        escrowService.jury.getProfile(),
        escrowService.jury.getHistory(),
      ]);
      setProfile(prof);
      setHistory(hist);
    } catch (err) {
      setError(
        getJuryErrorMessage(
          err,
          "Không thể tải lịch sử xét xử và thu nhập Thẩm phán."
        )
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const linkedWallets = useMemo(() => {
    const list = new Set<string>();
    if (session.user?.wallets) {
      for (const w of session.user.wallets) {
        if (w) list.add(w);
      }
    }
    if (session.user?.address) list.add(session.user.address);
    if (profile?.walletAddress) list.add(profile.walletAddress);
    if (claimTargetItem?.voteWalletAddress) {
      list.add(claimTargetItem.voteWalletAddress);
    }
    return Array.from(list);
  }, [
    session.user?.wallets,
    session.user?.address,
    profile?.walletAddress,
    claimTargetItem?.voteWalletAddress,
  ]);

  const openClaimDialog = (item: JuryHistoryItemDTO) => {
    setClaimError(null);
    const preferred =
      item.voteWalletAddress ||
      session.user?.wallets?.[0] ||
      session.user?.address ||
      profile?.walletAddress ||
      "";
    setClaimWallet(preferred);
    setClaimTargetItem(item);
  };

  const handleConfirmClaim = async () => {
    if (!claimTargetItem) return;
    setClaimError(null);
    setClaiming(true);
    try {
      let targetWallet =
        claimWallet ||
        claimTargetItem.voteWalletAddress ||
        session.user?.wallets?.[0] ||
        session.user?.address ||
        "";
      if (!targetWallet) {
        targetWallet = await session.connect();
        setClaimWallet(targetWallet);
      }
      await escrowService.jury.claimReward(claimTargetItem.caseId, targetWallet);
      const claimedAmount = BigInt(claimTargetItem.claimableMinor || "0");
      setClaimTargetItem(null);
      pushToast({
        tone: "emerald",
        title: `Đã ${TERMS.CLAIM.toLowerCase()} về ví`,
        description: `Đã chuyển ${formatUsdcMinor(claimedAmount)} về ví ${truncateMiddle(targetWallet, 6, 4)}.`,
      });
      await loadData();
    } catch (err) {
      setClaimError(
        getJuryErrorMessage(
          err,
          `Không thể ký ${TERMS.CLAIM.toLowerCase()} USDC về ví. Vui lòng kiểm tra ${TERMS.VARIAL_WALLET}.`
        )
      );
    } finally {
      setClaiming(false);
    }
  };

  const columns = useMemo<ResponsiveTableColumn<JuryHistoryItemDTO>[]>(
    () => [
      {
        key: "case",
        header: "Hồ sơ ẩn danh",
        cell: (item) => (
          <div className="min-w-[200px]">
            <div className="font-semibold text-vpay-ink">
              {item.redactedTitle}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-vpay-muted">
              <span>{item.category}</span>
              <span>•</span>
              <span>{item.amountBand}</span>
              {item.resolvedAt && (
                <>
                  <span>•</span>
                  <span>{formatUnixTimestampVi(item.resolvedAt)}</span>
                </>
              )}
            </div>
          </div>
        ),
      },
      {
        key: "myVote",
        header: "Phiếu của bạn",
        cell: (item) => {
          const statusMeta = getAssignmentStatusMeta(item.status);
          return (
            <div className="space-y-1">
              <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
              {item.myChoice && (
                <div className="text-xs font-medium text-vpay-ink">
                  {getSideLabel(item.myChoice)}
                </div>
              )}
            </div>
          );
        },
      },
      {
        key: "verdict",
        header: "Phán quyết chung",
        cell: (item) => {
          const isUnanimous = item.isUnanimous || item.voteSplit === "9-0";
          return (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-xs font-semibold text-vpay-ink">
                <CheckCircle2 className="h-3.5 w-3.5 text-vpay-emerald" />
                {getSideLabel(item.winnerSide)}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {item.voteSplit && (
                  <Badge
                    variant="outline"
                    className="font-mono-tabular text-[10px]"
                  >
                    Tỷ số {item.voteSplit}
                  </Badge>
                )}
                {isUnanimous && (
                  <Badge variant="emerald" className="text-[10px]">
                    <Sparkles className="h-2.5 w-2.5" />
                    Đồng thuận 9-0
                  </Badge>
                )}
              </div>
            </div>
          );
        },
      },
      {
        key: "stake",
        header: "Tiền cược",
        cell: (item) => {
          const stakeMinorStr =
            item.stakeMinor && item.stakeMinor !== "0"
              ? item.stakeMinor
              : profile?.fixedStakeMinor || DEFAULT_JURY_STAKE_MINOR;
          return (
            <div className="space-y-1 font-mono-tabular text-xs">
              <div className="font-semibold text-vpay-ink">
                {item.stakeMinor || item.stakeTxHash
                  ? formatUsdcMinor(stakeMinorStr)
                  : "—"}
              </div>
              {item.stakeTxHash && (
                <StellarTxBadge
                  hash={item.stakeTxHash}
                  label="Cược"
                  className="px-1.5 py-0.5 text-[11px]"
                />
              )}
            </div>
          );
        },
      },
      {
        key: "reward",
        header: "Thưởng / Nhận về",
        cell: (item) => {
          const slashed = BigInt(item.slashedMinor || "0") > 0n;
          const claimableBig = BigInt(item.claimableMinor || "0");
          const earnedBig = BigInt(item.totalEarnedMinor || "0");
          const bonusBig = BigInt(item.slashingBonusMinor || "0");
          const rewardLabelMinor =
            claimableBig > 0n ? claimableBig : earnedBig;
          if (slashed) {
            return (
              <span className="font-mono-tabular text-xs font-semibold text-vpay-danger">
                -{formatUsdcMinor(item.slashedMinor)}
              </span>
            );
          }
          return (
            <div className="space-y-0.5 font-mono-tabular text-xs">
              <div
                className={cn(
                  "font-semibold",
                  bonusBig > 0n ? "text-vpay-emerald" : "text-vpay-ink"
                )}
              >
                {rewardLabelMinor > 0n
                  ? formatUsdcMinor(rewardLabelMinor)
                  : formatUsdcMinor(0)}
              </div>
              {bonusBig > 0n ? (
                <div className="text-[11px] text-vpay-emerald">
                  Gồm +{formatUsdcMinor(bonusBig)} thưởng
                </div>
              ) : (
                <div className="font-sans text-[11px] text-vpay-muted">
                  0 USDC thưởng thêm
                </div>
              )}
            </div>
          );
        },
      },
      {
        key: "claim",
        header: "Trạng thái nhận",
        cell: (item) => {
          const slashed = BigInt(item.slashedMinor || "0") > 0n;
          const claimStatus =
            item.claimStatus ??
            (item.claimTxHash
              ? "CLAIMED"
              : slashed
                ? "SLASHED"
                : "NONE");
          const claimMeta = getClaimStatusMeta(claimStatus);
          return (
            <div className="space-y-1.5">
              <Badge variant={claimMeta.variant}>{claimMeta.label}</Badge>
              {claimStatus === "CLAIMABLE" && (
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="accent"
                    className="min-h-9 px-2.5 text-xs"
                    disabled={claiming}
                    onClick={() => openClaimDialog(item)}
                  >
                    {claiming && claimTargetItem?.caseId === item.caseId ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Wallet className="h-3.5 w-3.5" />
                    )}
                    {TERMS.CLAIM}
                  </Button>
                </div>
              )}
              {claimStatus === "CLAIMED" && item.claimTxHash && (
                <div>
                  <StellarTxBadge
                    hash={item.claimTxHash}
                    label="Nhận"
                    className="px-1.5 py-0.5 text-[11px]"
                  />
                </div>
              )}
            </div>
          );
        },
      },
      {
        key: "reputation",
        header: "Uy tín",
        cell: (item) => (
          <span
            className={cn(
              "font-mono-tabular text-xs font-bold",
              item.reputationDelta >= 0
                ? "text-vpay-emerald"
                : "text-vpay-danger"
            )}
          >
            {item.reputationDelta >= 0
              ? `+${item.reputationDelta}`
              : item.reputationDelta}
          </span>
        ),
      },
      {
        key: "actions",
        header: "Chi tiết",
        className: "text-right",
        cell: (item) => (
          <Button size="sm" variant="outline" className="min-h-9" asChild>
            <Link href={VPAY_ROUTES.APP_JURY_CASE(item.caseId)}>
              Xem hồ sơ
            </Link>
          </Button>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [claiming, claimTargetItem?.caseId, profile?.fixedStakeMinor]
  );

  if (loading) return <HistorySkeleton />;

  if (error) {
    return (
      <StateDisplay
        variant="error"
        title="Không thể tải lịch sử phán quyết"
        description={error}
        onAction={() => {
          setLoading(true);
          void loadData();
        }}
        secondaryActionLabel={`Về Bảng tin ${TERMS.JURY_SHORT}`}
        secondaryActionHref={VPAY_ROUTES.APP_JURY}
      />
    );
  }

  const accuracyPct =
    profile && profile.casesVoted > 0
      ? Math.round((profile.casesMajority / profile.casesVoted) * 100)
      : 100;
  const stakeLabel = formatUsdcMinor(
    profile?.fixedStakeMinor || DEFAULT_JURY_STAKE_MINOR
  );
  const totalEarnedBig = BigInt(profile?.totalEarnedMinor || "0");

  const modalStakeBig = BigInt(
    claimTargetItem?.stakeMinor && claimTargetItem.stakeMinor !== "0"
      ? claimTargetItem.stakeMinor
      : profile?.fixedStakeMinor || DEFAULT_JURY_STAKE_MINOR
  );
  const modalClaimableBig = BigInt(claimTargetItem?.claimableMinor || "0");
  const modalBonusBig = BigInt(claimTargetItem?.slashingBonusMinor || "0");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" size="sm" className="min-h-9" asChild>
          <Link href={VPAY_ROUTES.APP_JURY}>
            <ArrowLeft className="h-4 w-4" />
            Quay lại Bảng tin {TERMS.JURY_SHORT}
          </Link>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-9"
          onClick={() => {
            setLoading(true);
            void loadData();
          }}
        >
          <RefreshCw className="h-4 w-4" />
          Làm mới
        </Button>
      </div>

      {/* KPI Cards */}
      {profile && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="pt-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                <span>Điểm uy tín</span>
                <Award className="h-4 w-4 text-vpay-emerald" />
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-ink">
                {profile.reputationScore} điểm
              </div>
              <p className="mt-1 text-xs text-vpay-muted">
                Tỷ lệ đồng thuận đa số: {accuracyPct}%
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                <span>Tổng thù lao đã nhận</span>
                <Coins className="h-4 w-4 text-vpay-emerald" />
              </div>
              <div
                className={cn(
                  "mt-2 font-mono-tabular text-2xl font-bold",
                  totalEarnedBig > 0n ? "text-vpay-emerald" : "text-vpay-ink"
                )}
              >
                {totalEarnedBig > 0n
                  ? `+${formatUsdcMinor(totalEarnedBig)}`
                  : formatUsdcMinor(0)}
              </div>
              <p className="mt-1 text-xs text-vpay-muted">
                Bao gồm phí cơ bản &amp; thưởng phân bổ (0 nếu không có quỹ phí)
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                <span>Án đã xét xử</span>
                <TrendingUp className="h-4 w-4 text-vpay-ink" />
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-ink">
                {profile.casesVoted} vụ án
              </div>
              <p className="mt-1 text-xs text-vpay-muted">
                {profile.casesMajority} đa số • {profile.casesMissed} quá hạn
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                <span>Ký quỹ bị khấu trừ</span>
                <ShieldAlert className="h-4 w-4 text-vpay-danger" />
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-ink">
                {formatUsdcMinor(profile.totalSlashedMinor)}
              </div>
              <p className="mt-1 text-xs text-vpay-muted">
                Do bỏ phiếu ngược đa số hoặc quá hạn
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {claimError && !claimTargetItem && (
        <Alert variant="destructive">
          <AlertDescription className="text-xs">{claimError}</AlertDescription>
        </Alert>
      )}

      {/* History Table / Empty State */}
      {history.length === 0 ? (
        <StateDisplay
          variant="empty"
          title="Chưa có lịch sử xét xử nào"
          description={`Khi bạn hoàn tất bỏ phiếu kín với mức cược ${stakeLabel} on-chain trong các vụ án của ${TERMS.JURY}, kết quả đối chiếu, phần thưởng và trạng thái nhận về ví sẽ hiển thị chi tiết tại đây.`}
          actionLabel={`Về Bảng tin ${TERMS.JURY_SHORT}`}
          actionHref={VPAY_ROUTES.APP_JURY}
        />
      ) : (
        <Card className="border-border shadow-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="h-4 w-4 text-vpay-emerald" />
              Chi tiết phán quyết &amp; {TERMS.CLAIM} ({history.length} hồ sơ)
            </CardTitle>
            <CardDescription>
              Theo dõi khoản cược {stakeLabel}, phần thưởng chia từ quỹ (nếu có) và
              bấm &ldquo;{TERMS.CLAIM}&rdquo; để rút USDC về ví Stellar.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0 md:p-0">
            <ResponsiveTable
              rows={history}
              getKey={(item) => item.assignmentId}
              columns={columns}
              caption={`Lịch sử xét xử ${TERMS.JURY}`}
            />
          </CardContent>
        </Card>
      )}

      <ConfirmActionDialog
        open={claimTargetItem !== null}
        onOpenChange={(open) => {
          if (!open && !claiming) {
            setClaimTargetItem(null);
            setClaimError(null);
          }
        }}
        title={`Xác nhận ${TERMS.CLAIM} về ví`}
        description={`Bạn sắp ký trên ${TERMS.VARIAL_WALLET} để nhận tiền cược và phần thưởng từ hồ sơ "${claimTargetItem?.redactedTitle ?? ""}".`}
        tone="financial"
        confirmLabel={`Ký ${TERMS.CLAIM} (${formatUsdcMinor(modalClaimableBig)})`}
        busy={claiming}
        onConfirm={handleConfirmClaim}
      >
        {claimTargetItem && (
          <div className="space-y-3 text-xs">
            <div className="space-y-1.5 rounded-lg border border-border bg-surface-lowest p-3">
              <div className="flex items-center justify-between">
                <span className="text-vpay-muted">Gốc cược hoàn lại:</span>
                <span className="font-mono-tabular font-semibold text-vpay-ink">
                  {formatUsdcMinor(modalStakeBig)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-vpay-muted">Thưởng chia từ quỹ:</span>
                <span
                  className={cn(
                    "font-mono-tabular font-semibold",
                    modalBonusBig > 0n ? "text-vpay-emerald" : "text-vpay-ink"
                  )}
                >
                  {modalBonusBig > 0n
                    ? `+${formatUsdcMinor(modalBonusBig)}`
                    : "0,00 USDC (không có thưởng thêm)"}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-1.5 font-bold text-vpay-ink">
                <span>Tổng nhận về ví:</span>
                <span className="font-mono-tabular text-sm text-vpay-emerald-deep">
                  {formatUsdcMinor(modalClaimableBig)}
                </span>
              </div>
            </div>

            {linkedWallets.length > 1 ? (
              <div className="space-y-1.5">
                <Label
                  htmlFor="history-claim-wallet-select"
                  className="text-xs font-semibold"
                >
                  Chọn ví Stellar nhận tiền
                </Label>
                <Select value={claimWallet} onValueChange={setClaimWallet}>
                  <SelectTrigger
                    id="history-claim-wallet-select"
                    className="h-9 font-mono-tabular text-xs"
                  >
                    <SelectValue placeholder="Chọn ví nhận thưởng" />
                  </SelectTrigger>
                  <SelectContent>
                    {linkedWallets.map((addr) => (
                      <SelectItem
                        key={addr}
                        value={addr}
                        className="font-mono-tabular text-xs"
                      >
                        {truncateMiddle(addr, 10, 6)}
                        {claimTargetItem.voteWalletAddress === addr
                          ? " (Ví đã cược)"
                          : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : claimWallet ? (
              <div className="flex items-center justify-between rounded-lg border border-border bg-surface-lowest px-3 py-2">
                <span className="text-vpay-muted">Ví nhận tiền:</span>
                <code className="font-mono-tabular font-semibold text-vpay-ink">
                  {truncateMiddle(claimWallet, 8, 6)}
                </code>
              </div>
            ) : null}

            {claimError && (
              <Alert variant="destructive">
                <AlertDescription className="text-xs">{claimError}</AlertDescription>
              </Alert>
            )}
          </div>
        )}
      </ConfirmActionDialog>
    </div>
  );
}
