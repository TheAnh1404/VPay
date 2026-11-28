"use client";

import React from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { label as phaseLabel } from "@/components/live/model";
import {
  isDisputePhase,
  isTerminalPhase,
} from "@/components/features/returns/dispute-flow-helpers";

interface AdminOpsChartsProps {
  totals: Array<{ phase: string; n: number }>;
  alertsCount: number;
  network?: string;
  logistics?: string;
}

export function AdminOpsCharts({
  totals,
  alertsCount,
  network = "TESTNET",
  logistics = "simulated",
}: AdminOpsChartsProps) {
  const totalDeals = totals.reduce((sum, item) => sum + item.n, 0);
  const disputedCount = totals
    .filter((t) => isDisputePhase(t.phase))
    .reduce((sum, t) => sum + t.n, 0);
  const settledCount = totals
    .filter((t) => isTerminalPhase(t.phase))
    .reduce((sum, t) => sum + t.n, 0);
  const activeNormalCount = Math.max(
    0,
    totalDeals - disputedCount - settledCount
  );

  const segments = [
    {
      label: "Đang vận hành bình thường",
      count: activeNormalCount,
      color: "#16865b",
    },
    {
      label: "Tranh chấp / Hoàn hàng",
      count: disputedCount,
      color: "#ba1a1a",
    },
    {
      label: "Đã tất toán / Hủy",
      count: settledCount,
      color: "#151719",
    },
  ].map((s) => ({
    ...s,
    percent: totalDeals > 0 ? Math.round((s.count / totalDeals) * 100) : 0,
  }));

  const maxCount = Math.max(1, ...totals.map((t) => t.n));

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {/* Phase Bar Distribution */}
      <Card className="lg:col-span-2">
        <CardHeader className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">
              Phân bổ giao dịch theo 15 pha hợp đồng Soroban
            </CardTitle>
            <CardDescription>
              Dữ liệu trực tiếp từ <code className="font-mono-tabular">/api/v1/admin/dashboard</code>
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="emerald" className="font-mono-tabular text-[11px]">
              Stellar {network}
            </Badge>
            <Badge variant="outline" className="font-mono-tabular text-[11px]">
              Logistics: {logistics}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {totals.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-10 text-center text-xs text-vpay-muted">
              Chưa có giao dịch nào trong hệ thống.
            </div>
          ) : (
            <div className="space-y-2.5">
              {totals.map((row) => {
                const widthPct = Math.max(
                  4,
                  Math.round((row.n / maxCount) * 100)
                );
                const barColor = isDisputePhase(row.phase)
                  ? "bg-vpay-danger"
                  : isTerminalPhase(row.phase)
                    ? "bg-primary"
                    : "bg-vpay-emerald";

                return (
                  <div key={row.phase} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-vpay-ink">
                        {phaseLabel(row.phase)}{" "}
                        <span className="font-mono-tabular text-[11px] text-vpay-muted">
                          ({row.phase})
                        </span>
                      </span>
                      <span className="font-mono-tabular font-semibold text-vpay-ink">
                        {row.n}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-low">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Live Donut Overview */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            Cơ cấu {totalDeals} giao dịch
          </CardTitle>
          <CardDescription>
            Cảnh báo đang mở:{" "}
            <strong className="font-mono-tabular text-vpay-ink">
              {alertsCount}
            </strong>
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col items-center justify-between gap-4">
          <div className="relative flex h-40 w-40 items-center justify-center">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
              <circle
                cx="60"
                cy="60"
                r="46"
                fill="none"
                stroke="#eff4ff"
                strokeWidth="14"
              />
              {(() => {
                if (totalDeals === 0) return null;
                const circumference = 2 * Math.PI * 46;
                let offset = 0;
                return segments.map((seg) => {
                  const dash = (seg.count / totalDeals) * circumference;
                  const el = (
                    <circle
                      key={seg.label}
                      cx="60"
                      cy="60"
                      r="46"
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="14"
                      strokeDasharray={`${dash} ${circumference - dash}`}
                      strokeDashoffset={-offset}
                    />
                  );
                  offset += dash;
                  return el;
                });
              })()}
            </svg>
            <div className="absolute text-center">
              <div className="font-mono-tabular text-2xl font-bold text-vpay-ink">
                {totalDeals}
              </div>
              <div className="text-[11px] font-medium text-vpay-muted">
                Tổng giao dịch
              </div>
            </div>
          </div>

          <div className="w-full space-y-2">
            {segments.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between text-xs"
              >
                <span className="flex items-center gap-2 text-vpay-ink">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.label}
                </span>
                <span className="font-mono-tabular font-semibold text-vpay-ink">
                  {item.count}{" "}
                  <span className="font-normal text-vpay-muted">
                    ({item.percent}%)
                  </span>
                </span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
