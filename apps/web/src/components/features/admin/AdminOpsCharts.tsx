"use client";

import React, { useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { phaseLabel } from "@/lib/terminology";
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
  const [activeSegment, setActiveSegment] = useState<string | null>(null);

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
      key: "normal",
      label: "Đang vận hành bình thường",
      count: activeNormalCount,
      color: "var(--vpay-emerald)",
    },
    {
      key: "disputed",
      label: "Khiếu nại / Hoàn hàng",
      count: disputedCount,
      color: "var(--vpay-error)",
    },
    {
      key: "settled",
      label: "Đã tất toán / Hủy",
      count: settledCount,
      color: "var(--vpay-primary)",
    },
  ].map((s) => ({
    ...s,
    percent: totalDeals > 0 ? Math.round((s.count / totalDeals) * 100) : 0,
  }));

  const maxCount = Math.max(1, ...totals.map((t) => t.n));
  const hovered = segments.find((s) => s.key === activeSegment) ?? null;
  const donutSummary = segments
    .map((s) => `${s.label}: ${s.count} (${s.percent}%)`)
    .join(", ");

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
              Tổng hợp số lượng hợp đồng ký quỹ theo từng giai đoạn vận hành.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="emerald" className="font-mono-tabular text-xs">
              Stellar {network}
            </Badge>
            <Badge variant="outline" className="font-mono-tabular text-xs">
              Giao nhận: {logistics === "relay" ? "Cầu nối hãng" : "Mô phỏng"}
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
                const widthPct =
                  row.n > 0
                    ? Math.max(4, Math.round((row.n / maxCount) * 100))
                    : 0;
                const barColor = isDisputePhase(row.phase)
                  ? "bg-vpay-danger"
                  : isTerminalPhase(row.phase)
                    ? "bg-primary"
                    : "bg-vpay-emerald";

                return (
                  <div key={row.phase} className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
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
                    <div
                      className="h-2.5 w-full overflow-hidden rounded-full bg-surface-low"
                      role="progressbar"
                      aria-valuenow={row.n}
                      aria-valuemin={0}
                      aria-valuemax={maxCount}
                      aria-label={`${phaseLabel(row.phase)}: ${row.n} giao dịch`}
                    >
                      {widthPct > 0 && (
                        <div
                          className={`h-full rounded-full transition-all ${barColor}`}
                          style={{ width: `${widthPct}%` }}
                        />
                      )}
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
          <div className="relative flex h-44 w-44 items-center justify-center">
            <svg
              viewBox="0 0 120 120"
              role="img"
              aria-label={`Biểu đồ cơ cấu ${totalDeals} giao dịch: ${donutSummary}`}
              className="h-full w-full -rotate-90"
            >
              <title>
                Cơ cấu {totalDeals} giao dịch ({donutSummary})
              </title>
              <circle
                cx="60"
                cy="60"
                r="46"
                fill="none"
                stroke="var(--vpay-surface-low)"
                strokeWidth="14"
              />
              {(() => {
                if (totalDeals === 0) return null;
                const circumference = 2 * Math.PI * 46;
                let offset = 0;
                return segments.map((seg) => {
                  const dash = (seg.count / totalDeals) * circumference;
                  const currentOffset = offset;
                  offset += dash;
                  if (seg.count <= 0) return null;
                  const isActive = activeSegment === seg.key;
                  return (
                    <circle
                      key={seg.key}
                      cx="60"
                      cy="60"
                      r="46"
                      fill="none"
                      stroke={seg.color}
                      strokeWidth={isActive ? 17 : 14}
                      strokeDasharray={`${dash} ${Math.max(0, circumference - dash)}`}
                      strokeDashoffset={-currentOffset}
                      onClick={() =>
                        setActiveSegment((prev) =>
                          prev === seg.key ? null : seg.key
                        )
                      }
                      onMouseEnter={() => setActiveSegment(seg.key)}
                      onMouseLeave={() => setActiveSegment(null)}
                      className="cursor-pointer transition-all"
                    >
                      <title>
                        {seg.label}: {seg.count} ({seg.percent}%)
                      </title>
                    </circle>
                  );
                });
              })()}
            </svg>
            <div className="pointer-events-none absolute text-center">
              <div className="font-mono-tabular text-2xl font-bold text-vpay-ink">
                {hovered ? hovered.count : totalDeals}
              </div>
              <div className="max-w-[92px] truncate text-[11px] font-medium text-vpay-muted">
                {hovered ? `${hovered.percent}%` : "Tổng giao dịch"}
              </div>
            </div>
          </div>

          <div
            role="status"
            aria-live="polite"
            className="min-h-8 w-full rounded-lg border border-border bg-surface-low/60 px-3 py-1.5 text-center text-xs text-vpay-ink"
          >
            {hovered ? (
              <span>
                <strong>{hovered.label}:</strong> {hovered.count} giao dịch (
                {hovered.percent}%)
              </span>
            ) : (
              <span className="text-vpay-muted">
                Di chuột hoặc chạm vào mục để xem chi tiết tỷ trọng
              </span>
            )}
          </div>

          <div className="w-full space-y-1.5">
            {segments.map((item) => {
              const isActive = activeSegment === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() =>
                    setActiveSegment((prev) =>
                      prev === item.key ? null : item.key
                    )
                  }
                  onMouseEnter={() => setActiveSegment(item.key)}
                  onMouseLeave={() => setActiveSegment(null)}
                  onFocus={() => setActiveSegment(item.key)}
                  onBlur={() => setActiveSegment(null)}
                  className={`flex min-h-9 w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                    isActive ? "bg-surface-low font-medium" : "hover:bg-surface-low/60"
                  }`}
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
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
