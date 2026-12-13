"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, RefreshCw, RotateCcw, Search } from "lucide-react";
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
import {
  ResponsiveTable,
  type ResponsiveTableColumn,
} from "@/components/shared/ResponsiveTable";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  ArbPartialLoadAlert,
  CopyableId,
  SlaUrgencyChip,
} from "@/components/features/arb-ops/ArbSharedControls";
import {
  compareBySlaDeadline,
  getArbStageMeta,
  getDealEscrowProps,
  getSlaUrgency,
  useArbitrationCases,
  type LiveArbCaseRow,
} from "@/components/features/arb-ops/arb-ops-data";
import { isTerminalPhase } from "@/components/features/returns/dispute-flow-helpers";
import { useWalletAccount } from "@/components/live/session";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { phaseLabel } from "@/lib/terminology";

type ScopeTab = "OPEN" | "RESOLVED" | "ALL";
type PhaseFilter =
  | "ALL"
  | "Disputed"
  | "ReturnDisputed"
  | "ReturnRequired"
  | "ReturnInspect"
  | "Released"
  | "Refunded"
  | "Split";
type SlaSort = "DEADLINE_ASC" | "DEADLINE_DESC";

const PAGE_SIZE = 10;

export function ArbitrationCasesTableView() {
  const { user } = useWalletAccount();
  const { rows, loading, refreshing, error, partialErrors, lastUpdatedAt, refresh } =
    useArbitrationCases(user.address);

  const [scopeTab, setScopeTab] = useState<ScopeTab>("OPEN");
  const [search, setSearch] = useState("");
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>("ALL");
  const [slaSort, setSlaSort] = useState<SlaSort>("DEADLINE_ASC");
  const [page, setPage] = useState(1);

  const counts = useMemo(() => {
    let open = 0;
    let resolved = 0;
    for (const r of rows) {
      if (isTerminalPhase(r.summary.phase)) resolved += 1;
      else open += 1;
    }
    return { open, resolved, all: rows.length };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...rows]
      .filter((r) => {
        const terminal = isTerminalPhase(r.summary.phase);
        if (scopeTab === "OPEN" && terminal) return false;
        if (scopeTab === "RESOLVED" && !terminal) return false;
        if (phaseFilter !== "ALL" && r.summary.phase !== phaseFilter) return false;
        if (!q) return true;
        return (
          r.summary.id.toLowerCase().includes(q) ||
          (r.order?.terms.title ?? "").toLowerCase().includes(q) ||
          (r.order?.buyer ?? "").toLowerCase().includes(q) ||
          (r.order?.seller ?? "").toLowerCase().includes(q) ||
          phaseLabel(r.summary.phase).toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        compareBySlaDeadline(
          a,
          b,
          slaSort === "DEADLINE_DESC" ? "desc" : "asc"
        )
      );
  }, [rows, scopeTab, phaseFilter, search, slaSort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pagedRows = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  );

  const hasFilters =
    scopeTab !== "OPEN" ||
    phaseFilter !== "ALL" ||
    search.trim() !== "" ||
    slaSort !== "DEADLINE_ASC";

  const handleReset = () => {
    setScopeTab("OPEN");
    setPhaseFilter("ALL");
    setSlaSort("DEADLINE_ASC");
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
      cell: (item) => (
        <div className="space-y-1">
          <CopyableId value={item.summary.id} label="mã hồ sơ" />
          <div className="font-mono-tabular text-[11px] text-vpay-muted">
            Phiên bản #{item.summary.revision}
          </div>
        </div>
      ),
    },
    {
      key: "title",
      header: "Giao dịch & Hai bên",
      cell: (item) => (
        <div className="max-w-xs space-y-0.5">
          <Link
            href={VPAY_ROUTES.ARBITRATION_CASE(item.summary.id)}
            className="block truncate font-semibold text-vpay-ink hover:text-vpay-emerald hover:underline"
          >
            {item.order?.terms.title ?? "Chưa tải được chi tiết"}
          </Link>
          {item.order ? (
            <div className="font-mono-tabular text-[11px] text-vpay-muted">
              Mua: {item.order.buyer ? truncateMiddle(item.order.buyer, 4, 4) : "—"} · Bán:{" "}
              {truncateMiddle(item.order.seller, 4, 4)}
            </div>
          ) : (
            <div className="text-[11px] text-amber-800">
              {item.loadError ?? "Đang chờ tải lại"}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "amount",
      header: "Giá trị ký quỹ",
      cell: (item) => {
        if (!item.order) {
          return <span className="text-xs text-vpay-muted">Chưa tải được</span>;
        }
        return <EscrowAmount {...getDealEscrowProps(item.order)} size="sm" />;
      },
    },
    {
      key: "phase",
      header: "Trạng thái",
      cell: (item) => {
        const stageMeta = getArbStageMeta(item.stage);
        return (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge status={item.summary.phase} />
            <Badge variant={stageMeta.badgeVariant}>{stageMeta.label}</Badge>
          </div>
        );
      },
    },
    {
      key: "evidence",
      header: "Chứng cứ",
      cell: (item) => (
        <span className="font-mono-tabular text-xs text-vpay-ink">
          {item.order ? `${item.order.evidence.length} tệp` : "—"}
        </span>
      ),
    },
    {
      key: "deadline",
      header: "Hạn SLA",
      cell: (item) => {
        const due = item.summary.reviewDue ?? item.summary.deadline;
        const terminal = isTerminalPhase(item.summary.phase);
        return (
          <div className="space-y-1">
            {!terminal && getSlaUrgency(due).level !== "none" && (
              <SlaUrgencyChip dueUnix={due} />
            )}
            <div className="font-mono-tabular text-xs text-vpay-muted">
              {formatUnixTimestampVi(due)}
            </div>
          </div>
        );
      },
    },
    {
      key: "action",
      header: "Thao tác",
      className: "text-right",
      cell: (item) => (
        <Button variant="outline" size="sm" asChild className="min-h-9">
          <Link href={VPAY_ROUTES.ARBITRATION_CASE(item.summary.id)}>
            Mở hồ sơ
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
            <CardTitle className="text-base">
              Hồ sơ được phân công ({filtered.length})
            </CardTitle>
            <CardDescription>
              Danh sách các giao dịch tranh chấp đã giao cho ví Trọng tài viên hiện
              tại.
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
            aria-label="Làm mới danh sách hồ sơ"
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
          <SegmentedTabs<ScopeTab>
            ariaLabel="Phạm vi hồ sơ phân xử"
            size="sm"
            value={scopeTab}
            onValueChange={(next) => {
              setScopeTab(next);
              setPhaseFilter("ALL");
              setPage(1);
            }}
            items={[
              { value: "OPEN", label: "Đang mở", count: counts.open },
              { value: "RESOLVED", label: "Đã quyết toán", count: counts.resolved },
              { value: "ALL", label: "Tất cả", count: counts.all },
            ]}
          />

          <div className="grid gap-3 rounded-xl border border-border bg-surface-low/40 p-3.5 md:grid-cols-12 md:items-end">
            <div className="space-y-1.5 md:col-span-5">
              <Label htmlFor="cases-search" className="text-xs">
                Tìm kiếm hồ sơ
              </Label>
              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
                <Input
                  id="cases-search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Tìm mã giao dịch, tên sản phẩm, địa chỉ ví..."
                  className="w-full bg-surface-lowest pl-9"
                />
              </div>
            </div>

            <div className="space-y-1.5 md:col-span-3">
              <Label htmlFor="cases-phase" className="text-xs">
                Trạng thái
              </Label>
              <Select
                value={phaseFilter}
                onValueChange={(v) => {
                  setPhaseFilter(v as PhaseFilter);
                  setPage(1);
                }}
              >
                <SelectTrigger id="cases-phase" className="bg-surface-lowest">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Tất cả trạng thái</SelectItem>
                  <SelectItem value="Disputed">{phaseLabel("Disputed")}</SelectItem>
                  <SelectItem value="ReturnDisputed">
                    {phaseLabel("ReturnDisputed")}
                  </SelectItem>
                  <SelectItem value="ReturnRequired">
                    {phaseLabel("ReturnRequired")}
                  </SelectItem>
                  <SelectItem value="ReturnInspect">
                    {phaseLabel("ReturnInspect")}
                  </SelectItem>
                  <SelectItem value="Released">{phaseLabel("Released")}</SelectItem>
                  <SelectItem value="Refunded">{phaseLabel("Refunded")}</SelectItem>
                  <SelectItem value="Split">{phaseLabel("Split")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 md:col-span-3">
              <Label htmlFor="cases-sort" className="text-xs">
                Sắp xếp theo hạn SLA
              </Label>
              <Select
                value={slaSort}
                onValueChange={(v) => {
                  setSlaSort(v as SlaSort);
                  setPage(1);
                }}
              >
                <SelectTrigger id="cases-sort" className="bg-surface-lowest">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DEADLINE_ASC">Sớm nhất trước</SelectItem>
                  <SelectItem value="DEADLINE_DESC">Muộn nhất trước</SelectItem>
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
                aria-label="Đặt lại bộ lọc hồ sơ"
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
                title="Chưa có hồ sơ phù hợp"
                description="Không có hồ sơ phân xử nào khớp với bộ lọc hiện tại."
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
