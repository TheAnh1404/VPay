"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  FileSearch,
  Gavel,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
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
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  ArbKpiCards,
  ArbPartialLoadAlert,
  CopyableId,
  SlaUrgencyChip,
} from "@/components/features/arb-ops/ArbSharedControls";
import {
  compareBySlaDeadline,
  getArbStageMeta,
  getDealEscrowProps,
  getSlaUrgency,
  summarizeArbCases,
  useArbitrationCases,
  type ArbStageKey,
} from "@/components/features/arb-ops/arb-ops-data";
import { isTerminalPhase } from "@/components/features/returns/dispute-flow-helpers";
import { getDealPrincipalMinor } from "@/components/features/transactions/transaction-helpers";
import { useWalletAccount } from "@/components/live/session";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { phaseLabel } from "@/lib/terminology";

type StageTab = "ALL" | Exclude<ArbStageKey, "RESOLVED">;
type PhaseFilter = "ALL" | "Disputed" | "ReturnDisputed" | "ReturnRequired" | "ReturnInspect";
type SlaFilter = "ALL" | "URGENT" | "WARNING" | "NORMAL";
type SortMode = "DEADLINE_ASC" | "DEADLINE_DESC" | "AMOUNT_DESC";

const PAGE_SIZE = 8;

export function ArbitrationQueueView() {
  const { user } = useWalletAccount();
  const { rows, loading, refreshing, error, partialErrors, lastUpdatedAt, refresh } =
    useArbitrationCases(user.address);

  const [stageTab, setStageTab] = useState<StageTab>("ALL");
  const [search, setSearch] = useState("");
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>("ALL");
  const [slaFilter, setSlaFilter] = useState<SlaFilter>("ALL");
  const [sortMode, setSortMode] = useState<SortMode>("DEADLINE_ASC");
  const [page, setPage] = useState(1);

  const activeRows = useMemo(
    () => rows.filter((r) => !isTerminalPhase(r.summary.phase)),
    [rows]
  );

  const portfolioSummary = useMemo(() => summarizeArbCases(rows), [rows]);

  const stageCounts = useMemo(() => {
    const counts: Record<StageTab, number> = {
      ALL: activeRows.length,
      PENDING_ACCEPT: 0,
      EVIDENCE_WAIT: 0,
      READY_TO_DECIDE: 0,
      RETURN_FLOW: 0,
      DECLINED: 0,
    };
    for (const r of activeRows) {
      if (r.stage !== "RESOLVED") {
        counts[r.stage] = (counts[r.stage] ?? 0) + 1;
      }
    }
    return counts;
  }, [activeRows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...activeRows]
      .filter((r) => (stageTab === "ALL" ? true : r.stage === stageTab))
      .filter((r) =>
        phaseFilter === "ALL" ? true : r.summary.phase === phaseFilter
      )
      .filter((r) => {
        if (slaFilter === "ALL") return true;
        const due = r.summary.reviewDue ?? r.summary.deadline;
        const level = getSlaUrgency(due).level;
        if (slaFilter === "URGENT") {
          return level === "expired" || level === "critical";
        }
        if (slaFilter === "WARNING") return level === "warning";
        return level === "normal" || level === "none";
      })
      .filter((r) => {
        if (!q) return true;
        return (
          r.summary.id.toLowerCase().includes(q) ||
          (r.order?.terms.title ?? "").toLowerCase().includes(q) ||
          (r.order?.buyer ?? "").toLowerCase().includes(q) ||
          (r.order?.seller ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortMode === "AMOUNT_DESC") {
          const amtA = a.order ? BigInt(getDealPrincipalMinor(a.order)) : 0n;
          const amtB = b.order ? BigInt(getDealPrincipalMinor(b.order)) : 0n;
          if (amtA === amtB) return 0;
          return amtB > amtA ? 1 : -1;
        }
        return compareBySlaDeadline(
          a,
          b,
          sortMode === "DEADLINE_DESC" ? "desc" : "asc"
        );
      });
  }, [activeRows, stageTab, phaseFilter, slaFilter, search, sortMode]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pagedRows = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  );

  const hasActiveFilters =
    stageTab !== "ALL" ||
    phaseFilter !== "ALL" ||
    slaFilter !== "ALL" ||
    search.trim() !== "" ||
    sortMode !== "DEADLINE_ASC";

  const handleResetFilters = () => {
    setStageTab("ALL");
    setPhaseFilter("ALL");
    setSlaFilter("ALL");
    setSortMode("DEADLINE_ASC");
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

  return (
    <div className="space-y-6">
      <ArbKpiCards summary={portfolioSummary} fourthCard="ready" />

      <ArbPartialLoadAlert
        errors={partialErrors}
        onRetry={() => void refresh()}
      />

      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="text-base">
              Hàng đợi phân xử ({filtered.length})
            </CardTitle>
            <CardDescription>
              Sắp xếp theo hạn xử lý SLA; ưu tiên các hồ sơ sắp hết hạn rà soát.
              {lastUpdatedAt
                ? ` Cập nhật lúc ${formatUnixTimestampVi(lastUpdatedAt)}.`
                : ""}
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            aria-label="Làm mới hàng đợi phân xử"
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
          <SegmentedTabs<StageTab>
            ariaLabel="Lọc hàng đợi theo giai đoạn thụ lý"
            size="sm"
            value={stageTab}
            onValueChange={(next) => {
              setStageTab(next);
              setPage(1);
            }}
            items={[
              { value: "ALL", label: "Tất cả", count: stageCounts.ALL },
              {
                value: "PENDING_ACCEPT",
                label: "Chờ tiếp nhận",
                count: stageCounts.PENDING_ACCEPT,
              },
              {
                value: "EVIDENCE_WAIT",
                label: "Chờ chứng cứ",
                count: stageCounts.EVIDENCE_WAIT,
              },
              {
                value: "READY_TO_DECIDE",
                label: "Sẵn sàng phán quyết",
                count: stageCounts.READY_TO_DECIDE,
              },
              {
                value: "RETURN_FLOW",
                label: "Hoàn hàng",
                count: stageCounts.RETURN_FLOW,
              },
              {
                value: "DECLINED",
                label: "Đã từ chối",
                count: stageCounts.DECLINED,
              },
            ]}
          />

          {/* Filter Bar */}
          <div className="grid gap-3 rounded-xl border border-border bg-surface-low/40 p-3.5 md:grid-cols-12 md:items-end">
            <div className="space-y-1.5 md:col-span-4">
              <Label htmlFor="queue-search" className="text-xs">
                Tìm kiếm hồ sơ
              </Label>
              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
                <Input
                  id="queue-search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Mã giao dịch, tên sản phẩm, địa chỉ ví..."
                  className="w-full bg-surface-lowest pl-9"
                />
              </div>
            </div>

            <div className="space-y-1.5 md:col-span-3">
              <Label htmlFor="queue-phase-filter" className="text-xs">
                Trạng thái giao dịch
              </Label>
              <Select
                value={phaseFilter}
                onValueChange={(v) => {
                  setPhaseFilter(v as PhaseFilter);
                  setPage(1);
                }}
              >
                <SelectTrigger
                  id="queue-phase-filter"
                  className="bg-surface-lowest"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Tất cả trạng thái</SelectItem>
                  <SelectItem value="Disputed">
                    {phaseLabel("Disputed")}
                  </SelectItem>
                  <SelectItem value="ReturnDisputed">
                    {phaseLabel("ReturnDisputed")}
                  </SelectItem>
                  <SelectItem value="ReturnRequired">
                    {phaseLabel("ReturnRequired")}
                  </SelectItem>
                  <SelectItem value="ReturnInspect">
                    {phaseLabel("ReturnInspect")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="queue-sla-filter" className="text-xs">
                Mức độ SLA
              </Label>
              <Select
                value={slaFilter}
                onValueChange={(v) => {
                  setSlaFilter(v as SlaFilter);
                  setPage(1);
                }}
              >
                <SelectTrigger
                  id="queue-sla-filter"
                  className="bg-surface-lowest"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Tất cả mức</SelectItem>
                  <SelectItem value="URGENT">Khẩn / Quá hạn</SelectItem>
                  <SelectItem value="WARNING">Sắp đến hạn (&lt; 12h)</SelectItem>
                  <SelectItem value="NORMAL">Trong hạn</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="queue-sort" className="text-xs">
                Sắp xếp
              </Label>
              <Select
                value={sortMode}
                onValueChange={(v) => {
                  setSortMode(v as SortMode);
                  setPage(1);
                }}
              >
                <SelectTrigger id="queue-sort" className="bg-surface-lowest">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DEADLINE_ASC">Hạn SLA gần nhất</SelectItem>
                  <SelectItem value="DEADLINE_DESC">Hạn SLA xa nhất</SelectItem>
                  <SelectItem value="AMOUNT_DESC">Giá trị cao nhất</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!hasActiveFilters}
                onClick={handleResetFilters}
                aria-label="Đặt lại bộ lọc hàng đợi"
                title="Đặt lại bộ lọc"
                className="min-h-10 w-full bg-surface-lowest"
              >
                <RotateCcw className="h-4 w-4" />
                <span className="md:hidden">Đặt lại</span>
              </Button>
            </div>
          </div>

          {filtered.length === 0 ? (
            <StateDisplay
              variant="empty"
              compact
              title="Hàng đợi phân xử đang trống"
              description="Không có hồ sơ đang mở nào khớp với bộ lọc hiện tại."
              actionLabel={hasActiveFilters ? "Đặt lại bộ lọc" : undefined}
              onAction={hasActiveFilters ? handleResetFilters : undefined}
            />
          ) : (
            <>
              <div className="space-y-3">
                {pagedRows.map((item) => {
                  const stageMeta = getArbStageMeta(item.stage);
                  const due = item.summary.reviewDue ?? item.summary.deadline;
                  const canDecide = ["Disputed", "ReturnDisputed"].includes(
                    item.summary.phase
                  );

                  return (
                    <div
                      key={item.summary.id}
                      className="rounded-xl border border-border bg-surface-lowest p-4 shadow-card transition-shadow hover:shadow-elevated"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <CopyableId
                            value={item.summary.id}
                            label="mã hồ sơ"
                            head={7}
                            tail={5}
                          />
                          <StatusBadge status={item.summary.phase} />
                          <Badge variant={stageMeta.badgeVariant}>
                            {stageMeta.label}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <SlaUrgencyChip dueUnix={due} />
                          <span className="font-mono-tabular text-xs text-vpay-muted">
                            {formatUnixTimestampVi(due)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 grid gap-4 lg:grid-cols-12 lg:items-center">
                        <div className="min-w-0 space-y-1.5 lg:col-span-5">
                          <Link
                            href={VPAY_ROUTES.ARBITRATION_CASE(item.summary.id)}
                            className="block truncate text-sm font-bold text-vpay-ink hover:text-vpay-emerald hover:underline"
                          >
                            {item.order?.terms.title ??
                              `Hồ sơ ${truncateMiddle(item.summary.id, 6, 4)}`}
                          </Link>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-vpay-muted">
                            {item.order ? (
                              <>
                                <span className="inline-flex items-center gap-1">
                                  <ShieldCheck className="h-3.5 w-3.5 text-vpay-emerald" />
                                  {item.order.evidence.length} chứng cứ SHA-256
                                </span>
                                <span className="font-mono-tabular">
                                  Phiên bản #{item.summary.revision}
                                </span>
                              </>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-amber-800">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                {item.loadError ?? "Chưa tải được chi tiết hồ sơ"}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1 rounded-lg border border-border/70 bg-surface-low/40 px-3 py-2 text-xs lg:col-span-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-vpay-muted">Người mua:</span>
                            <span className="font-mono-tabular font-medium text-vpay-ink">
                              {item.order?.buyer
                                ? truncateMiddle(item.order.buyer, 5, 4)
                                : "—"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-vpay-muted">Người bán:</span>
                            <span className="font-mono-tabular font-medium text-vpay-ink">
                              {item.order?.seller
                                ? truncateMiddle(item.order.seller, 5, 4)
                                : "—"}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 lg:col-span-4 lg:justify-end">
                          {item.order && (
                            <EscrowAmount
                              {...getDealEscrowProps(item.order)}
                              size="sm"
                            />
                          )}

                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              asChild
                              className="min-h-9"
                            >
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
                              className="min-h-9"
                            >
                              <Link
                                href={VPAY_ROUTES.ARBITRATION_CASE(
                                  item.summary.id
                                )}
                              >
                                <Gavel className="h-3.5 w-3.5" />
                                Thụ lý
                                <ArrowRight className="h-3.5 w-3.5" />
                              </Link>
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <Pagination
                page={safePage}
                pageCount={pageCount}
                onPageChange={setPage}
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
