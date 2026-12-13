"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import {
  ArrowRight,
  FolderKanban,
  Gavel,
  History,
  Inbox,
  RefreshCw,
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
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  ArbKpiCards,
  ArbPartialLoadAlert,
  CopyableId,
  SlaUrgencyChip,
} from "@/components/features/arb-ops/ArbSharedControls";
import {
  ARB_STAGES,
  compareBySlaDeadline,
  getDealEscrowProps,
  resolveOrderVndTotal,
  summarizeArbCases,
  useArbitrationCases,
} from "@/components/features/arb-ops/arb-ops-data";
import { isTerminalPhase } from "@/components/features/returns/dispute-flow-helpers";
import {
  getDealAsset,
  getDealPrincipalMinor,
} from "@/components/features/transactions/transaction-helpers";
import { useWalletAccount } from "@/components/live/session";
import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";

export function ArbitrationDashboardView() {
  const { user } = useWalletAccount();
  const { rows, loading, refreshing, error, partialErrors, lastUpdatedAt, refresh } =
    useArbitrationCases(user.address);

  const summary = useMemo(() => summarizeArbCases(rows), [rows]);

  const stageGroups = useMemo(() => {
    return ARB_STAGES.map((stage) => {
      const matched = rows.filter((r) => r.stage === stage.key);
      let totalUsdc = 0n;
      let totalXlm = 0n;
      let totalVnd = 0n;
      for (const r of matched) {
        if (!r.order) continue;
        const amt = BigInt(getDealPrincipalMinor(r.order));
        const asset = getDealAsset(r.order);
        if (asset === "USDC") totalUsdc += amt;
        else totalXlm += amt;

        totalVnd += resolveOrderVndTotal(r.order);
      }
      return {
        ...stage,
        count: matched.length,
        totalUsdc: totalUsdc.toString(),
        totalXlm: totalXlm.toString(),
        totalVnd: totalVnd.toString(),
      };
    });
  }, [rows]);

  const activeQueue = useMemo(() => {
    return [...rows]
      .filter((r) => !isTerminalPhase(r.summary.phase))
      .sort((a, b) => compareBySlaDeadline(a, b, "asc"));
  }, [rows]);

  if (loading) return <StateDisplay variant="loading" />;

  if (error) {
    return (
      <StateDisplay
        variant="error"
        description={error}
        onAction={() => void refresh()}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface-lowest p-5 shadow-card lg:flex-row lg:items-center">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent">{TERMS.ARBITRATION_PORTAL}</Badge>
            {lastUpdatedAt && (
              <span className="font-mono-tabular text-xs text-vpay-muted">
                Cập nhật lúc {formatUnixTimestampVi(lastUpdatedAt)}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-vpay-muted">
            <span>Ví {TERMS.ARBITRATOR.toLowerCase()} đang hoạt động:</span>
            <CopyableId value={user.address} label="địa chỉ ví trọng tài" />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            aria-label="Làm mới tổng quan trọng tài"
            onClick={() => void refresh()}
            className="min-h-9"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`}
            />
            Làm mới
          </Button>
          <Button variant="outline" size="sm" asChild className="min-h-9">
            <Link href={VPAY_ROUTES.ARBITRATION_CASES}>
              <FolderKanban className="h-4 w-4" />
              Danh sách hồ sơ
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild className="min-h-9">
            <Link href={VPAY_ROUTES.ARBITRATION_HISTORY}>
              <History className="h-4 w-4" />
              Lịch sử phán quyết
            </Link>
          </Button>
          {activeQueue[0] && (
            <Button variant="accent" size="sm" asChild className="min-h-9">
              <Link href={VPAY_ROUTES.ARBITRATION_CASE(activeQueue[0].summary.id)}>
                <Gavel className="h-4 w-4" />
                Xử lý hồ sơ ưu tiên
              </Link>
            </Button>
          )}
        </div>
      </div>

      <ArbKpiCards summary={summary} fourthCard="resolved" />

      <ArbPartialLoadAlert
        errors={partialErrors}
        onRetry={() => void refresh()}
      />

      {/* Stage Breakdown Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {stageGroups.map((st) => (
          <Card key={st.key} className="flex flex-col justify-between">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <Badge variant={st.badgeVariant}>{st.label}</Badge>
                <span className="font-mono-tabular text-xl font-bold text-vpay-ink">
                  {st.count}
                </span>
              </div>
              <CardDescription className="pt-1 text-xs">
                {st.description}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <EscrowAmount
                amount={st.totalUsdc}
                asset="USDC"
                vndAmount={BigInt(st.totalVnd) > 0n ? st.totalVnd : undefined}
                vndLabelMode="indicative"
                size="sm"
              />
              {BigInt(st.totalXlm) > 0n && (
                <div className="mt-1 font-mono-tabular text-[11px] text-vpay-muted">
                  +{" "}
                  {formatAssetFromBaseUnits(st.totalXlm, "XLM", {
                    showUnit: true,
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Priority Queue */}
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 sm:flex-row">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Inbox className="h-4 w-4 text-vpay-emerald" />
              Hàng đợi ưu tiên theo hạn xử lý
            </CardTitle>
            <CardDescription>
              Các hồ sơ cần tiếp nhận, yêu cầu bổ sung chứng cứ hoặc ký phán quyết
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" asChild className="min-h-9">
            <Link href={VPAY_ROUTES.ARBITRATION_QUEUE}>
              Xem toàn bộ hàng đợi
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {activeQueue.length === 0 ? (
            <StateDisplay
              variant="empty"
              compact
              title="Hiện không có hồ sơ chờ phân xử"
              description="Khi Quản trị viên phân công hồ sơ khiếu nại cho ví của bạn, vụ việc sẽ xuất hiện tại đây."
            />
          ) : (
            activeQueue.slice(0, 6).map((item) => {
              const due = item.summary.reviewDue ?? item.summary.deadline;
              return (
                <div
                  key={item.summary.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface-low/40 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <CopyableId value={item.summary.id} label="mã hồ sơ" />
                      <StatusBadge status={item.summary.phase} />
                      <SlaUrgencyChip dueUnix={due} />
                    </div>
                    <div className="truncate text-sm font-semibold text-vpay-ink">
                      {item.order?.terms.title ?? "Chưa tải được chi tiết hồ sơ"}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-vpay-muted">
                      <span>Hạn SLA: {formatUnixTimestampVi(due)}</span>
                      {item.order && (
                        <span>Chứng cứ: {item.order.evidence.length} tệp</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {item.order && (
                      <EscrowAmount
                        {...getDealEscrowProps(item.order)}
                        size="sm"
                      />
                    )}
                    <Button variant="accent" size="sm" asChild className="min-h-9">
                      <Link href={VPAY_ROUTES.ARBITRATION_CASE(item.summary.id)}>
                        Mở hồ sơ
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
