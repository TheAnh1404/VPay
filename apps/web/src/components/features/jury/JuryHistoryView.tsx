"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  EyeOff,
  History,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ResponsiveTable,
  type ResponsiveTableColumn,
} from "@/components/shared/ResponsiveTable";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { cn } from "@/lib/utils";
import { escrowService } from "@/services/escrow.service";
import type { JurorProfileDTO, JuryHistoryItemDTO } from "@/types/vpay";
import {
  getAssignmentStatusMeta,
  getJuryErrorMessage,
  getSideLabel,
} from "@/components/features/jury/jury-helpers";

function HistorySkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        {[1, 2, 3].map((i) => (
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
  const [profile, setProfile] = useState<JurorProfileDTO | null>(null);
  const [history, setHistory] = useState<JuryHistoryItemDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
          "Không thể tải lịch sử bỏ phiếu Trọng tài của bạn."
        )
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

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
              {item.myChoice ? (
                <div className="text-xs font-medium text-vpay-ink">
                  {getSideLabel(item.myChoice)}
                </div>
              ) : (
                <div className="flex items-center gap-1 text-[11px] text-vpay-muted">
                  <EyeOff className="h-3 w-3" />
                  Đang niêm phong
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
          if (!item.winnerSide) {
            return (
              <span className="inline-flex items-center gap-1 text-xs text-vpay-muted">
                <EyeOff className="h-3.5 w-3.5" />
                Ẩn kết quả trong 3 ngày vote
              </span>
            );
          }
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
                {item.isUnanimous && (
                  <Badge variant="emerald" className="text-[10px]">
                    <Sparkles className="h-2.5 w-2.5" />
                    Đồng thuận 100%
                  </Badge>
                )}
              </div>
            </div>
          );
        },
      },
      {
        key: "contractTx",
        header: "Xác nhận hợp đồng",
        cell: (item) => (
          <div className="space-y-1 text-xs">
            <div className="font-medium text-vpay-emerald">0 USDC cược</div>
            {item.stakeTxHash && (
              <StellarTxBadge
                hash={item.stakeTxHash}
                label="Tx vote"
                className="px-1.5 py-0.5 text-[11px]"
              />
            )}
            {item.voteWalletAddress && (
              <div className="font-mono-tabular text-[11px] text-vpay-muted">
                {truncateMiddle(item.voteWalletAddress, 6, 4)}
              </div>
            )}
          </div>
        ),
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
            {item.reputationDelta > 0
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
    []
  );

  if (loading) return <HistorySkeleton />;

  if (error) {
    return (
      <StateDisplay
        variant="error"
        title="Không thể tải lịch sử bỏ phiếu"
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
        <div className="grid gap-4 sm:grid-cols-3">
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
                <span>Hồ sơ đã vote</span>
                <TrendingUp className="h-4 w-4 text-vpay-ink" />
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-ink">
                {profile.casesVoted} hồ sơ
              </div>
              <p className="mt-1 text-xs text-vpay-muted">
                {profile.casesMajority} hồ sơ theo đa số
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                <span>Cơ chế bỏ phiếu</span>
                <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
              </div>
              <div className="mt-2 text-xl font-bold text-vpay-emerald">
                0 USDC cược
              </div>
              <p className="mt-1 text-xs text-vpay-muted">
                Ký xác nhận hợp đồng • Không cược tiền
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* History Table / Empty State */}
      {history.length === 0 ? (
        <StateDisplay
          variant="empty"
          title="Chưa có lịch sử bỏ phiếu nào"
          description={`Khi bạn ký xác nhận hợp đồng để bỏ phiếu cho các khiếu nại trong ${TERMS.JURY}, lịch sử giao dịch on-chain và kết quả sau 3 ngày sẽ hiển thị tại đây.`}
          actionLabel={`Về Bảng tin ${TERMS.JURY_SHORT}`}
          actionHref={VPAY_ROUTES.APP_JURY}
        />
      ) : (
        <Card className="border-border shadow-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="h-4 w-4 text-vpay-emerald" />
              Lịch sử bỏ phiếu hợp đồng ({history.length} hồ sơ)
            </CardTitle>
            <CardDescription>
              Số lượng phiếu và kết quả chung chỉ hiển thị sau khi kết thúc thời
              hạn bỏ phiếu 3 ngày.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0 md:p-0">
            <ResponsiveTable
              rows={history}
              getKey={(item) => item.assignmentId}
              columns={columns}
              caption={`Lịch sử bỏ phiếu ${TERMS.JURY}`}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
