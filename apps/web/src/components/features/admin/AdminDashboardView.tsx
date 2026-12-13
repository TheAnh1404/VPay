"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Cpu,
  Lock,
  RefreshCw,
  Scale,
  ShieldAlert,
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
import { AdminOpsCharts } from "@/components/features/admin/AdminOpsCharts";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { StateDisplay } from "@/components/shared/StateDisplay";
import {
  isDisputePhase,
  isTerminalPhase,
} from "@/components/features/returns/dispute-flow-helpers";
import { errorMessage } from "@/lib/errors";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { label as alertLabel } from "@/components/live/model";
import type {
  AdminDashboardOverview,
  LiveAlert,
  LivePolicy,
} from "@/types/vpay";

const TIME_ONLY_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

export function AdminDashboardView() {
  const [overview, setOverview] = useState<AdminDashboardOverview | null>(null);
  const [alerts, setAlerts] = useState<LiveAlert[]>([]);
  const [policy, setPolicy] = useState<LivePolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    try {
      const [dash, alertList, pol] = await Promise.all([
        escrowService.admin.getDashboard(),
        escrowService.admin.listAlerts(),
        escrowService.getPolicy().catch(() => null),
      ]);
      setOverview(dash);
      setAlerts(alertList);
      if (pol) setPolicy(pol);
      setLastUpdatedAt(new Date());
      setError(null);
    } catch (err) {
      setError(
        errorMessage(err, "Không thể tải bảng điều khiển quản trị.")
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const timer = setInterval(() => void loadData(true), 15000);
    return () => clearInterval(timer);
  }, [loadData]);

  if (loading) return <StateDisplay variant="loading" />;

  if (error || !overview) {
    return (
      <StateDisplay
        variant="error"
        description={error ?? undefined}
        onAction={() => void loadData()}
      />
    );
  }

  const totalDeals = overview.totals.reduce((sum, t) => sum + t.n, 0);
  const disputeCount = overview.totals
    .filter((t) => isDisputePhase(t.phase))
    .reduce((sum, t) => sum + t.n, 0);
  const settledCount = overview.totals
    .filter((t) => isTerminalPhase(t.phase))
    .reduce((sum, t) => sum + t.n, 0);
  const openAlerts = alerts.filter((a) => a.state !== "Closed");

  const fxRate = policy?.fx?.fxRateNum ?? policy?.fx?.vndPerUsdc ?? null;
  const fxDen = policy?.fx?.fxRateDen ?? "1";

  const funnelSteps = overview.pilotFunnel
    ? [
        {
          key: "opened",
          label: "Mở lời mời",
          count: overview.pilotFunnel.opened,
          prev: overview.pilotFunnel.opened,
        },
        {
          key: "reserved",
          label: "Giữ chỗ",
          count: overview.pilotFunnel.reserved,
          prev: overview.pilotFunnel.opened,
        },
        {
          key: "signed",
          label: "Đã ký lệnh",
          count: overview.pilotFunnel.signed,
          prev: overview.pilotFunnel.reserved,
        },
        {
          key: "confirmed",
          label: "Stellar xác nhận",
          count: overview.pilotFunnel.confirmed,
          prev: overview.pilotFunnel.signed,
        },
      ]
    : [];
  const funnelBase = overview.pilotFunnel?.opened ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="emerald">
            <Cpu className="h-3.5 w-3.5" />
            Mạng {overview.network}
          </Badge>
          <Badge variant="outline">
            {overview.logistics === "relay"
              ? "Giao nhận qua cầu nối hãng"
              : "Giao nhận mô phỏng"}
          </Badge>
          {lastUpdatedAt && (
            <span className="inline-flex items-center gap-1.5 font-mono-tabular text-xs text-vpay-muted">
              <Clock className="h-3.5 w-3.5" />
              Cập nhật lúc {TIME_ONLY_FORMATTER.format(lastUpdatedAt)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={() => void loadData(true)}
            className="min-h-9"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
            />
            {refreshing ? "Đang làm mới..." : "Làm mới"}
          </Button>
          <Button variant="accent" size="sm" asChild className="min-h-9">
            <Link href={VPAY_ROUTES.ADMIN_RECONCILIATION}>
              <ShieldAlert className="h-4 w-4" />
              Ngoại lệ &amp; Đối soát ({overview.alerts})
            </Link>
          </Button>
        </div>
      </div>

      {/* Hero Locked Assets KPI */}
      <Card className="relative overflow-hidden border-border">
        <div className="absolute inset-x-0 top-0 h-1 bg-vpay-lime" />
        <CardHeader className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-vpay-lime/30 text-vpay-lime-ink">
              <Lock className="h-4 w-4" />
            </span>
            <div>
              <CardTitle className="text-base">
                Tài sản đang khóa trong ký quỹ
              </CardTitle>
              <CardDescription>
                Tổng giá trị đang được bảo vệ trong hợp đồng Soroban (chưa tất
                toán), kèm quy đổi VND tham chiếu.
              </CardDescription>
            </div>
          </div>
          {policy?.fx?.vndPerUsdc && (
            <Badge variant="outline" className="font-mono-tabular self-start sm:self-auto">
              1 USDC ≈ {Number(policy.fx.vndPerUsdc).toLocaleString("vi-VN")} ₫
            </Badge>
          )}
        </CardHeader>
        <CardContent className="flex flex-wrap items-baseline gap-6 pt-1">
          {overview.lockedTotals?.length ? (
            overview.lockedTotals.map((total) => (
              <div
                key={`${total.asset}:${total.issuer ?? ""}`}
                className="rounded-xl border border-border bg-surface-low/50 px-4 py-3"
              >
                <EscrowAmount
                  amount={total.amountMinor}
                  asset={total.asset}
                  indicativeFxRate={fxRate}
                  indicativeFxDen={fxDen}
                  size="xl"
                />
                {total.issuer && (
                  <p className="mt-1 font-mono-tabular text-[11px] text-vpay-muted">
                    Issuer: {truncateMiddle(total.issuer, 6, 4)}
                  </p>
                )}
              </div>
            ))
          ) : (
            <div className="rounded-xl border border-dashed border-border px-4 py-3 text-sm text-vpay-muted">
              Hiện chưa có tài sản đang khóa trong ký quỹ (0 USDC / 0 ₫).
            </div>
          )}
        </CardContent>
      </Card>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Tổng giao dịch
              </span>
              <Activity className="h-4 w-4 text-vpay-emerald" />
            </div>
            <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-ink">
              {totalDeals}
            </div>
            <p className="mt-1 text-xs text-vpay-muted">
              Toàn hệ thống Stellar {overview.network}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Khiếu nại / Hoàn hàng
              </span>
              <Scale className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-ink">
              {disputeCount}
            </div>
            <p className="mt-1 text-xs text-vpay-muted">
              Cần giám sát phân công &amp; SLA
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Ngoại lệ đang mở
              </span>
              <AlertTriangle className="h-4 w-4 text-vpay-danger" />
            </div>
            <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-ink">
              {overview.alerts}
            </div>
            <p className="mt-1 text-xs text-vpay-muted">
              Cảnh báo đối soát / quá hạn
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Đã tất toán / Hủy
              </span>
              <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
            </div>
            <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-ink">
              {settledCount}
            </div>
            <p className="mt-1 text-xs text-vpay-muted">
              Giải ngân / Hoàn tiền / Chia tiền / Hủy
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Pilot Funnel with Conversion % Bars */}
      {overview.pilotFunnel && (
        <Card>
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">
                Hành trình ký quỹ trong 30 ngày
              </CardTitle>
              <CardDescription>
                Số đơn tính từ lần đầu mở lời mời. Mỗi đơn được tính một lần ở
                mỗi bước.
              </CardDescription>
            </div>
            <Badge variant="outline" className="font-mono-tabular self-start sm:self-auto">
              Gián đoạn trước ký quỹ: {overview.pilotFunnel.interrupted}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {funnelSteps.map((step, idx) => {
                const overallPct =
                  funnelBase > 0 && step.count > 0
                    ? Math.round((step.count / funnelBase) * 100)
                    : 0;
                const stepPct =
                  idx === 0
                    ? overallPct
                    : step.prev > 0 && step.count > 0
                      ? Math.round((step.count / step.prev) * 100)
                      : 0;
                const barWidth =
                  step.count > 0 && overallPct > 0
                    ? Math.min(100, overallPct)
                    : 0;

                return (
                  <div
                    key={step.key}
                    className="space-y-2 rounded-xl border border-border bg-surface-low/40 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-vpay-muted">
                        {idx + 1}. {step.label}
                      </span>
                      <span className="font-mono-tabular text-xs font-semibold text-vpay-emerald-deep">
                        {overallPct}%
                      </span>
                    </div>
                    <div className="font-mono-tabular text-2xl font-bold text-vpay-ink">
                      {step.count}
                    </div>
                    <div
                      className="h-2 w-full overflow-hidden rounded-full bg-surface-container"
                      role="progressbar"
                      aria-valuenow={overallPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${step.label}: ${overallPct}%`}
                    >
                      {barWidth > 0 && (
                        <div
                          className="h-full rounded-full bg-vpay-emerald transition-all"
                          style={{ width: `${barWidth}%` }}
                        />
                      )}
                    </div>
                    <p className="text-[11px] text-vpay-muted">
                      {idx === 0
                        ? "Tổng đơn mở lời mời"
                        : `Chuyển tiếp từ bước trước: ${stepPct}%`}
                    </p>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      <AdminOpsCharts
        totals={overview.totals}
        alertsCount={overview.alerts}
        network={overview.network}
        logistics={overview.logistics}
      />

      {/* Open Alerts Feed */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">
              Cảnh báo đối soát cần chú ý ({openAlerts.length})
            </CardTitle>
            <CardDescription>
              Danh sách ngoại lệ đang mở hoặc chờ đối soát trên sổ cái.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            asChild
            className="min-h-9 self-start sm:self-auto"
          >
            <Link href={VPAY_ROUTES.ADMIN_RECONCILIATION}>
              Quản lý toàn bộ
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {openAlerts.length === 0 ? (
            <StateDisplay
              variant="empty"
              compact
              title="Không có cảnh báo đang mở"
              description="Sổ cái Soroban và hệ thống giao nhận đang đồng bộ bình thường."
            />
          ) : (
            openAlerts.slice(0, 6).map((a) => (
              <div
                key={`${a.deal}-${a.revision}-${a.kind}`}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface-low/50 p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        a.state === "Escalated" ? "warning" : "destructive"
                      }
                    >
                      {alertLabel(a.kind)}
                    </Badge>
                    <Badge
                      variant={
                        a.state === "Escalated" ? "warning" : "destructive"
                      }
                    >
                      {a.state === "Escalated" ? "Đang xử lý" : "Đang mở"}
                    </Badge>
                    <span className="font-mono-tabular text-xs text-vpay-muted">
                      Rev #{a.revision}
                    </span>
                  </div>
                  <div className="text-xs text-vpay-muted">
                    Giao dịch:{" "}
                    <span className="font-mono-tabular font-semibold text-vpay-ink">
                      {truncateMiddle(a.deal, 7, 5)}
                    </span>{" "}
                    • Hạn: {formatUnixTimestampVi(a.due)}
                    {a.owner && (
                      <> • Phụ trách: {truncateMiddle(a.owner, 5, 4)}</>
                    )}
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="min-h-9 self-start sm:self-auto"
                >
                  <Link href={VPAY_ROUTES.ADMIN_TX_DETAIL(a.deal)}>
                    Mở giao dịch
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
