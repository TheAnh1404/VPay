"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, History, RefreshCw, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { Pagination } from "@/components/shared/Pagination";
import {
  ResponsiveTable,
  type ResponsiveTableColumn,
} from "@/components/shared/ResponsiveTable";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import {
  ArbPartialLoadAlert,
  CopyableId,
} from "@/components/features/arb-ops/ArbSharedControls";
import {
  extractDecisionSummary,
  getDealEscrowProps,
  useArbitrationCases,
  type DealEscrowDisplayProps,
  type LiveArbCaseRow,
} from "@/components/features/arb-ops/arb-ops-data";
import { isTerminalPhase } from "@/components/features/returns/dispute-flow-helpers";
import { getDealPrincipalMinor } from "@/components/features/transactions/transaction-helpers";
import { useWalletAccount } from "@/components/live/session";
import { formatUnixTimestampVi } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { phaseLabel } from "@/lib/terminology";

type OutcomeFilter = "ALL" | "Released" | "Refunded" | "Split" | "Cancelled";
const PAGE_SIZE = 10;

function buildShareEscrowProps(
  order: NonNullable<LiveArbCaseRow["order"]>,
  shareBaseUnits: string
): DealEscrowDisplayProps {
  const base = getDealEscrowProps(order);
  const total = BigInt(getDealPrincipalMinor(order) || "0");
  const share = BigInt(shareBaseUnits || "0");
  const vndAmount =
    base.vndAmount && /^\d+$/.test(base.vndAmount) && total > 0n
      ? ((BigInt(base.vndAmount) * share) / total).toString()
      : undefined;
  return {
    ...base,
    amount: shareBaseUnits,
    vndAmount,
    indicativeFxRate: vndAmount ? undefined : base.indicativeFxRate,
  };
}

export function ArbitrationHistoryView() {
  const { user } = useWalletAccount();
  const { rows, loading, refreshing, error, partialErrors, refresh } =
    useArbitrationCases(user.address);
  const [search, setSearch] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>("ALL");
  const [page, setPage] = useState(1);

  const resolvedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => isTerminalPhase(r.summary.phase))
      .filter((r) =>
        outcomeFilter === "ALL" ? true : r.summary.phase === outcomeFilter
      )
      .filter((r) => {
        if (!q) return true;
        return (
          r.summary.id.toLowerCase().includes(q) ||
          (r.order?.terms.title ?? "").toLowerCase().includes(q) ||
          phaseLabel(r.summary.phase).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const decA = a.order ? extractDecisionSummary(a.order)?.decidedAt ?? 0 : 0;
        const decB = b.order ? extractDecisionSummary(b.order)?.decidedAt ?? 0 : 0;
        return decB - decA;
      });
  }, [rows, outcomeFilter, search]);

  const pageCount = Math.max(1, Math.ceil(resolvedRows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pagedRows = useMemo(
    () => resolvedRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [resolvedRows, safePage]
  );

  const hasFilters = outcomeFilter !== "ALL" || search.trim() !== "";

  const handleReset = () => {
    setOutcomeFilter("ALL");
    setSearch("");
    setPage(1);
  };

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

  const columns: ResponsiveTableColumn<LiveArbCaseRow>[] = [
    {
      key: "id",
      header: "Mã hồ sơ",
      cell: (item) => <CopyableId value={item.summary.id} label="mã hồ sơ" />,
    },
    {
      key: "title",
      header: "Sản phẩm",
      cell: (item) => (
        <span className="block max-w-xs truncate font-medium text-vpay-ink">
          {item.order?.terms.title ?? "Chưa tải được chi tiết"}
        </span>
      ),
    },
    {
      key: "phase",
      header: "Kết quả cuối",
      cell: (item) => <StatusBadge status={item.summary.phase} />,
    },
    {
      key: "buyerShare",
      header: "Hoàn Người mua",
      cell: (item) => {
        if (!item.order) return <span className="text-xs text-vpay-muted">—</span>;
        const amt =
          item.order.financial.allocatedBuyerMinor ??
          item.order.financial.paidBuyerStroops;
        return <EscrowAmount {...buildShareEscrowProps(item.order, amt)} size="sm" />;
      },
    },
    {
      key: "sellerShare",
      header: "Giải ngân Người bán",
      cell: (item) => {
        if (!item.order) return <span className="text-xs text-vpay-muted">—</span>;
        const amt =
          item.order.financial.allocatedSellerMinor ??
          item.order.financial.paidSellerStroops;
        return <EscrowAmount {...buildShareEscrowProps(item.order, amt)} size="sm" />;
      },
    },
    {
      key: "tx",
      header: "Biên nhận Stellar",
      cell: (item) => {
        const decision = item.order ? extractDecisionSummary(item.order) : null;
        return decision?.txHash ? (
          <StellarTxBadge hash={decision.txHash} label="Biên nhận" />
        ) : (
          <span className="text-xs text-vpay-muted">—</span>
        );
      },
    },
    {
      key: "decidedAt",
      header: "Thời điểm",
      cell: (item) => {
        const decision = item.order ? extractDecisionSummary(item.order) : null;
        return (
          <span className="font-mono-tabular text-xs text-vpay-muted">
            {decision?.decidedAt ? formatUnixTimestampVi(decision.decidedAt) : "—"}
          </span>
        );
      },
    },
    {
      key: "detail",
      header: "Chi tiết",
      className: "text-right",
      cell: (item) => (
        <Button variant="outline" size="sm" asChild className="min-h-9">
          <Link href={VPAY_ROUTES.ARBITRATION_CASE(item.summary.id)}>
            Xem
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <ArbPartialLoadAlert
        errors={partialErrors}
        onRetry={() => void refresh()}
      />

      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="h-4 w-4 text-vpay-emerald" />
              Lịch sử phán quyết đã tất toán ({resolvedRows.length})
            </CardTitle>
            <CardDescription>
              Tổng hợp các hồ sơ được phân công đã hoàn tất quyết toán trên sổ cái
              Stellar.
            </CardDescription>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            aria-label="Làm mới lịch sử phán quyết"
            onClick={() => void refresh()}
            className="min-h-9 self-start sm:self-auto"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`}
            />
            Làm mới
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-3 rounded-xl border border-border bg-surface-low/40 p-3.5 md:grid-cols-12 md:items-end">
            <div className="space-y-1.5 md:col-span-7">
              <Label htmlFor="history-search" className="text-xs">
                Tìm kiếm lịch sử phán quyết
              </Label>
              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
                <Input
                  id="history-search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Tìm mã hồ sơ hoặc tên giao dịch..."
                  className="w-full bg-surface-lowest pl-9"
                />
              </div>
            </div>

            <div className="space-y-1.5 md:col-span-4">
              <Label htmlFor="history-outcome" className="text-xs">
                Kết quả tất toán
              </Label>
              <Select
                value={outcomeFilter}
                onValueChange={(v) => {
                  setOutcomeFilter(v as OutcomeFilter);
                  setPage(1);
                }}
              >
                <SelectTrigger id="history-outcome" className="bg-surface-lowest">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Tất cả kết quả</SelectItem>
                  <SelectItem value="Released">{phaseLabel("Released")}</SelectItem>
                  <SelectItem value="Refunded">{phaseLabel("Refunded")}</SelectItem>
                  <SelectItem value="Split">{phaseLabel("Split")}</SelectItem>
                  <SelectItem value="Cancelled">{phaseLabel("Cancelled")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!hasFilters}
                onClick={handleReset}
                aria-label="Đặt lại bộ lọc lịch sử"
                title="Đặt lại bộ lọc"
                className="min-h-10 w-full bg-surface-lowest"
              >
                <RotateCcw className="h-4 w-4" />
                <span className="md:hidden">Đặt lại</span>
              </Button>
            </div>
          </div>

          <ResponsiveTable
            rows={pagedRows}
            getKey={(item) => item.summary.id}
            columns={columns}
            empty={
              <StateDisplay
                variant="empty"
                compact
                title="Chưa có phán quyết nào đã tất toán"
                description="Các hồ sơ đã hoàn tất giải ngân, hoàn tiền hoặc chia tiền sẽ được lưu trữ tại đây."
                actionLabel={hasFilters ? "Đặt lại bộ lọc" : undefined}
                onAction={hasFilters ? handleReset : undefined}
              />
            }
          />

          <Pagination
            page={safePage}
            pageCount={pageCount}
            onPageChange={setPage}
          />
        </CardContent>
      </Card>
    </div>
  );
}
