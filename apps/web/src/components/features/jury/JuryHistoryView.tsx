"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Coins,
  History,
  RefreshCw,
  ShieldAlert,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { formatUnixTimestampVi } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import type { JurorProfileDTO, JuryHistoryItemDTO } from "@/types/vpay";
import {
  formatUsdcMinor,
  getAssignmentStatusMeta,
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
        secondaryActionLabel="Về Bảng tin Hội đồng"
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
        <Button variant="outline" size="sm" asChild>
          <Link href={VPAY_ROUTES.APP_JURY}>
            <ArrowLeft className="h-4 w-4" />
            Quay lại Bảng tin Hội đồng
          </Link>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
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
              <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-emerald">
                +{formatUsdcMinor(profile.totalEarnedMinor)}
              </div>
              <p className="mt-1 text-xs text-vpay-muted">
                Bao gồm phí cơ bản &amp; thưởng phân bổ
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

      {/* History Table / Empty State */}
      {history.length === 0 ? (
        <StateDisplay
          variant="empty"
          title="Chưa có lịch sử xét xử nào"
          description="Khi bạn hoàn tất bỏ phiếu kín trong các vụ án của Hội đồng 9 người, kết quả đối chiếu, thù lao và điểm uy tín sẽ hiển thị chi tiết tại đây."
          actionLabel="Về Bảng tin Hội đồng"
          actionHref={VPAY_ROUTES.APP_JURY}
        />
      ) : (
        <Card className="border-border shadow-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="h-4 w-4 text-vpay-emerald" />
              Chi tiết phán quyết &amp; Thu nhập ({history.length} hồ sơ)
            </CardTitle>
            <CardDescription>
              Bao gồm các vụ đồng thuận tuyệt đối 9-0 (nhận đủ thù lao cơ bản)
              và các vụ có thưởng bổ sung từ phần ký quỹ vi phạm.
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Hồ sơ ẩn danh</TableHead>
                  <TableHead>Phiếu của bạn</TableHead>
                  <TableHead>Phán quyết chung</TableHead>
                  <TableHead>Phí cơ bản</TableHead>
                  <TableHead>Thưởng phân bổ</TableHead>
                  <TableHead>Khấu trừ</TableHead>
                  <TableHead>Uy tín</TableHead>
                  <TableHead className="text-right">Chi tiết</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((item) => {
                  const statusMeta = getAssignmentStatusMeta(item.status);
                  const isUnanimous =
                    item.isUnanimous || item.voteSplit === "9-0";
                  const slashed = BigInt(item.slashedMinor || "0") > 0n;
                  const bonus = BigInt(item.slashingBonusMinor || "0") > 0n;

                  return (
                    <TableRow key={item.assignmentId}>
                      <TableCell className="min-w-[220px]">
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
                              <span>
                                {formatUnixTimestampVi(item.resolvedAt)}
                              </span>
                            </>
                          )}
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="space-y-1">
                          <Badge variant={statusMeta.variant}>
                            {statusMeta.label}
                          </Badge>
                          {item.myChoice && (
                            <div className="text-xs font-medium text-vpay-ink">
                              {getSideLabel(item.myChoice)}
                            </div>
                          )}
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="space-y-1">
                          <div className="flex items-center gap-1 text-xs font-semibold text-vpay-ink">
                            <CheckCircle2 className="h-3.5 w-3.5 text-vpay-emerald" />
                            {getSideLabel(item.winnerSide)}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {item.voteSplit && (
                              <Badge variant="outline" className="font-mono-tabular text-[10px]">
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
                      </TableCell>

                      <TableCell className="font-mono-tabular text-xs font-semibold text-vpay-emerald">
                        +{formatUsdcMinor(item.baseRewardMinor)}
                      </TableCell>

                      <TableCell className="font-mono-tabular text-xs">
                        {bonus ? (
                          <span className="font-semibold text-vpay-emerald">
                            +{formatUsdcMinor(item.slashingBonusMinor)}
                          </span>
                        ) : (
                          <span className="text-vpay-muted">0,00 USDC</span>
                        )}
                      </TableCell>

                      <TableCell className="font-mono-tabular text-xs">
                        {slashed ? (
                          <span className="font-semibold text-vpay-danger">
                            -{formatUsdcMinor(item.slashedMinor)}
                          </span>
                        ) : (
                          <span className="text-vpay-muted">0,00 USDC</span>
                        )}
                      </TableCell>

                      <TableCell className="font-mono-tabular text-xs font-bold">
                        <span
                          className={
                            item.reputationDelta >= 0
                              ? "text-vpay-emerald"
                              : "text-vpay-danger"
                          }
                        >
                          {item.reputationDelta >= 0
                            ? `+${item.reputationDelta}`
                            : item.reputationDelta}
                        </span>
                      </TableCell>

                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" asChild>
                          <Link href={VPAY_ROUTES.APP_JURY_CASE(item.caseId)}>
                            Xem hồ sơ
                          </Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
