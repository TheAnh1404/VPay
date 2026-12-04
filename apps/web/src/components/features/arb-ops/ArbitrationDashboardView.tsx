"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import {
  AlarmClock,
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
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import {
  ARB_STAGES,
  useArbitrationCases,
} from "@/components/features/arb-ops/arb-ops-data";
import { isTerminalPhase } from "@/components/features/returns/dispute-flow-helpers";
import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { useWalletAccount } from "@/components/live/session";

export function ArbitrationDashboardView() {
  const { user } = useWalletAccount();
  const { rows, loading, error, refresh } = useArbitrationCases(user.address);

  const stageGroups = useMemo(() => {
    return ARB_STAGES.map((stage) => {
      const matched = rows.filter((r) => r.stage === stage.key);
      let totalUsdc = 0n;
      let totalXlm = 0n;
      for (const r of matched) {
        if (!r.order) continue;
        const amt = BigInt(getDealPrincipalMinor(r.order));
        if (getDealAsset(r.order) === "USDC") totalUsdc += amt;
        else totalXlm += amt;
      }
      return {
        ...stage,
        count: matched.length,
        totalUsdc: totalUsdc.toString(),
        totalXlm: totalXlm.toString(),
      };
    });
  }, [rows]);

  const activeQueue = useMemo(() => {
    return [...rows]
      .filter((r) => !isTerminalPhase(r.summary.phase))
      .sort((a, b) => (a.summary.reviewDue ?? a.summary.deadline) - (b.summary.reviewDue ?? b.summary.deadline));
  }, [rows]);

  const totalFrozenByAsset = useMemo(() => {
    let usdc = 0n;
    let xlm = 0n;
    for (const r of activeQueue) {
      if (!r.order) continue;
      const amt = BigInt(getDealPrincipalMinor(r.order));
      if (getDealAsset(r.order) === "USDC") usdc += amt;
      else xlm += amt;
    }
    return { usdc: usdc.toString(), xlm: xlm.toString() };
  }, [activeQueue]);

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
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent">Hội đồng Trọng tài VPay</Badge>
            <span className="font-mono-tabular text-xs text-vpay-muted">
              {activeQueue.length} hồ sơ đang thụ lý • Quỹ đang khóa:
            </span>
            <EscrowAmount amount={totalFrozenByAsset.usdc} asset="USDC" size="sm" />
            {BigInt(totalFrozenByAsset.xlm) > 0n && (
              <span className="font-mono-tabular text-xs text-vpay-muted">
                +{" "}
                {formatAssetFromBaseUnits(totalFrozenByAsset.xlm, "XLM", {
                  showUnit: true,
                })}
              </span>
            )}
          </div>
          <p className="text-sm text-vpay-muted">
            Danh sách các vụ việc Soroban được Admin phân công trực tiếp cho ví{" "}
            <code className="font-mono-tabular text-vpay-ink">
              {truncateMiddle(user.address, 6, 4)}
            </code>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void refresh()}>
            <RefreshCw className="h-4 w-4" />
            Làm mới
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={VPAY_ROUTES.ARBITRATION_CASES}>
              <FolderKanban className="h-4 w-4" />
              Danh sách hồ sơ
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={VPAY_ROUTES.ARBITRATION_HISTORY}>
              <History className="h-4 w-4" />
              Lịch sử phán quyết
            </Link>
          </Button>
          {activeQueue[0] && (
            <Button variant="accent" size="sm" asChild>
              <Link href={VPAY_ROUTES.ARBITRATION_CASE(activeQueue[0].summary.id)}>
                <Gavel className="h-4 w-4" />
                Xử lý hồ sơ ưu tiên
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Stage Breakdown Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {stageGroups.map((st) => (
          <Card key={st.key}>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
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
              <EscrowAmount amount={st.totalUsdc} asset="USDC" size="sm" />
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
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Inbox className="h-4 w-4 text-vpay-emerald" />
              Hàng đợi ưu tiên theo hạn xử lý
            </CardTitle>
            <CardDescription>
              Các hồ sơ cần tiếp nhận, yêu cầu bổ sung hoặc ký lệnh decide
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" asChild>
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
              description="Khi Quản trị viên phân công hồ sơ Disputed hoặc ReturnDisputed cho ví của bạn, vụ việc sẽ xuất hiện tại đây."
            />
          ) : (
            activeQueue.slice(0, 6).map((item) => {
              const due = item.summary.reviewDue ?? item.summary.deadline;
              const countdown = getUnixCountdownParts(due);
              return (
                <div
                  key={item.summary.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface-low/40 p-4 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular text-xs font-bold text-vpay-ink">
                        {truncateMiddle(item.summary.id, 6, 4)}
                      </span>
                      <StatusBadge status={item.summary.phase} />
                      <Badge variant="outline">
                        Rev #{item.summary.revision}
                      </Badge>
                    </div>
                    <div className="text-sm font-semibold text-vpay-ink">
                      {item.order?.terms.title ?? "Hồ sơ ký quỹ Soroban"}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-vpay-muted">
                      <span className="inline-flex items-center gap-1">
                        <AlarmClock className="h-3.5 w-3.5 text-amber-600" />
                        {due === 0 ? "Chưa có hạn xử lý" : countdown.expired
                          ? "Đã quá hạn"
                          : `Còn ${countdown.label}`}{" "}
                        {due > 0 && `(${formatUnixTimestampVi(due)})`}
                      </span>
                      {item.order && (
                        <span>
                          Chứng cứ: {item.order.evidence.length} tệp
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {item.order && (
                      <EscrowAmount
                        amount={getDealPrincipalMinor(item.order)}
                        asset={getDealAsset(item.order)}
                        vndAmount={getDealVndInfo(item.order).vndAmount}
                        vndLabelMode={getDealVndInfo(item.order).mode}
                        size="sm"
                      />
                    )}
                    <Button variant="accent" size="sm" asChild>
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
