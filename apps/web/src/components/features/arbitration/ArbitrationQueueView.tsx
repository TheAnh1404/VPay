"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Clock,
  FileSearch,
  Gavel,
  RefreshCw,
  Search,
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
import { Input } from "@/components/ui/input";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import {
  getArbStageMeta,
  useArbitrationCases,
} from "@/components/features/arb-ops/arb-ops-data";
import { isTerminalPhase } from "@/components/features/returns/dispute-flow-helpers";
import {
  formatUnixTimestampVi,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { useWalletAccount } from "@/components/live/session";

export function ArbitrationQueueView() {
  const { user } = useWalletAccount();
  const { rows, loading, error, refresh } = useArbitrationCases(user.address);
  const [search, setSearch] = useState("");
  const [phaseFilter, setPhaseFilter] = useState<"ALL" | "Disputed" | "ReturnDisputed">(
    "ALL"
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...rows]
      .filter((r) => !isTerminalPhase(r.summary.phase))
      .filter((r) =>
        phaseFilter === "ALL" ? true : r.summary.phase === phaseFilter
      )
      .filter((r) => {
        if (!q) return true;
        return (
          r.summary.id.toLowerCase().includes(q) ||
          (r.order?.terms.title ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (a.summary.reviewDue ?? a.summary.deadline) - (b.summary.reviewDue ?? b.summary.deadline));
  }, [rows, search, phaseFilter]);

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
      <Card>
        <CardHeader className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="text-base">
              Hàng đợi phân xử ({filtered.length})
            </CardTitle>
            <CardDescription>
              Sắp xếp theo hạn xử lý sớm nhất để tránh quá hạn rà soát
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm mã hoặc tiêu đề..."
                className="pl-9"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refresh()}
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { key: "ALL", label: "Tất cả đang mở" },
                { key: "Disputed", label: "Tranh chấp chính (Disputed)" },
                { key: "ReturnDisputed", label: "Hàng hoàn (ReturnDisputed)" },
              ] as const
            ).map((btn) => (
              <Button
                key={btn.key}
                type="button"
                size="sm"
                variant={phaseFilter === btn.key ? "default" : "outline"}
                onClick={() => setPhaseFilter(btn.key)}
              >
                {btn.label}
              </Button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <StateDisplay
              variant="empty"
              compact
              title="Hàng đợi phân xử đang trống"
              description="Không có hồ sơ đang mở nào khớp với bộ lọc hiện tại."
            />
          ) : (
            <div className="space-y-3">
              {filtered.map((item) => {
                const stageMeta = getArbStageMeta(item.stage);
                const due = item.summary.reviewDue ?? item.summary.deadline;
                const countdown = getUnixCountdownParts(due);
                const canDecide = ["Disputed", "ReturnDisputed"].includes(
                  item.summary.phase
                );

                return (
                  <div
                    key={item.summary.id}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface-lowest p-4 sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-tabular text-xs font-bold text-vpay-ink">
                          {truncateMiddle(item.summary.id, 7, 5)}
                        </span>
                        <StatusBadge status={item.summary.phase} />
                        <Badge variant={stageMeta.badgeVariant}>
                          {stageMeta.label}
                        </Badge>
                      </div>
                      <div className="text-sm font-semibold text-vpay-ink">
                        {item.order?.terms.title ?? "Hồ sơ ký quỹ Soroban"}
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-xs text-vpay-muted">
                        <span className="inline-flex items-center gap-1 font-mono-tabular">
                          <Clock className="h-3.5 w-3.5 text-amber-600" />
                          {countdown.expired
                            ? "Quá hạn"
                            : `Còn ${countdown.label}`}{" "}
                          • {formatUnixTimestampVi(due)}
                        </span>
                        {item.order && (
                          <span>
                            {item.order.evidence.length} chứng cứ SHA-256
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {item.order && (
                        <EscrowAmount
                          amount={getDealPrincipalMinor(item.order)}
                          asset={getDealAsset(item.order)}
                          vndAmount={getDealVndInfo(item.order).vndAmount}
                          vndLabelMode={getDealVndInfo(item.order).mode}
                          size="sm"
                          className="mr-2"
                        />
                      )}
                      <Button variant="outline" size="sm" asChild>
                        <Link
                          href={VPAY_ROUTES.ARBITRATION_PREPARE(
                            item.summary.id
                          )}
                        >
                          <FileSearch className="h-3.5 w-3.5" />
                          Chuẩn bị
                        </Link>
                      </Button>
                      <Button
                        variant={canDecide ? "accent" : "default"}
                        size="sm"
                        asChild
                      >
                        <Link
                          href={VPAY_ROUTES.ARBITRATION_CASE(item.summary.id)}
                        >
                          <Gavel className="h-3.5 w-3.5" />
                          Thụ lý
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
