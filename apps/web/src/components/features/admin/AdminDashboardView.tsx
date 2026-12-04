"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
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
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  getErrorMessage,
  isDisputePhase,
  isTerminalPhase,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { label as phaseLabel } from "@/components/live/model";
import type { AdminDashboardOverview, LiveAlert } from "@/types/vpay";

export function AdminDashboardView() {
  const [overview, setOverview] = useState<AdminDashboardOverview | null>(null);
  const [alerts, setAlerts] = useState<LiveAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [dash, alertList] = await Promise.all([
        escrowService.admin.getDashboard(),
        escrowService.admin.listAlerts(),
      ]);
      setOverview(dash);
      setAlerts(alertList);
      setError(null);
    } catch (err) {
      setError(
        getErrorMessage(err, "Không thể tải bảng điều khiển quản trị.")
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const timer = setInterval(() => void loadData(), 15000);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="emerald">
            <Cpu className="h-3.5 w-3.5" />
            Mạng {overview.network}
          </Badge>
          <Badge variant="outline">
            {overview.logistics === "relay" ? "Giao nhận qua cầu nối hãng" : "Giao nhận mô phỏng"}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadData()}
          >
            <RefreshCw className="h-4 w-4" />
            Làm mới
          </Button>
          <Button variant="accent" size="sm" asChild>
            <Link href={VPAY_ROUTES.ADMIN_RECONCILIATION}>
              <ShieldAlert className="h-4 w-4" />
              Ngoại lệ & Đối soát ({overview.alerts})
            </Link>
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Tài sản đang khóa trong ký quỹ</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-5">
          {overview.lockedTotals?.length
            ? overview.lockedTotals.map((total) => (
                <div key={`${total.asset}:${total.issuer ?? ""}`}>
                  <EscrowAmount amount={total.amountMinor} asset={total.asset} />
                  {total.issuer && <p className="text-xs text-vpay-muted">Issuer {truncateMiddle(total.issuer)}</p>}
                </div>
              ))
            : <p className="text-sm text-vpay-muted">Chưa có tài sản đang khóa.</p>}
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
              Toàn hệ thống Stellar Testnet
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Tranh chấp / Hoàn hàng
              </span>
              <Scale className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-ink">
              {disputeCount}
            </div>
            <p className="mt-1 text-xs text-vpay-muted">
              Cần giám sát phân công & SLA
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
              Released / Refunded / Split / Cancelled
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Live Charts */}
      {overview.pilotFunnel && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Hành trình ký quỹ trong 30 ngày</CardTitle>
            <CardDescription>Số đơn tính từ lần đầu mở lời mời. Mỗi đơn được tính một lần ở mỗi bước.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[
                ["Mở lời mời", overview.pilotFunnel.opened],
                ["Giữ chỗ", overview.pilotFunnel.reserved],
                ["Đã ký lệnh", overview.pilotFunnel.signed],
                ["Stellar xác nhận", overview.pilotFunnel.confirmed],
              ].map(([label, count]) => (
                <div key={label}>
                  <dt className="text-xs text-vpay-muted">{label}</dt>
                  <dd className="text-xl font-semibold tabular-nums">{count}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-xs text-vpay-muted">
              {overview.pilotFunnel.interrupted} đơn chưa ký quỹ có lệnh thất bại hoặc hết hạn.
            </p>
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
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">
              Cảnh báo đối soát cần chú ý ({openAlerts.length})
            </CardTitle>
            <CardDescription>
              Trực tiếp từ <code className="font-mono-tabular">/api/v1/admin/alerts</code>
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" asChild>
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
                      {phaseLabel(a.kind)}
                    </Badge>
                    <StatusBadge status={a.state} />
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

                <Button variant="outline" size="sm" asChild>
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
