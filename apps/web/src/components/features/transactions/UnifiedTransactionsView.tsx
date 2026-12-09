"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  PlusCircle,
  RefreshCw,
  Search,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useOptionalAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  ALL_LIVE_PHASES,
  getDealActiveDeadline,
  getDealAsset,
  getDealPrincipalMinor,
  getDealRoleForAddress,
  getDealVndInfo,
  getLiveLabel,
  isFinalEscrowPhase,
  needsUserAction,
} from "@/components/features/transactions/transaction-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { escrowService } from "@/services/escrow.service";
import type { LiveDealSummary } from "@/types/vpay";

interface UnifiedTransactionsViewProps {
  initialRole?: string;
}

type RoleTab = "" | "buying" | "selling";

function normalizeRole(raw?: string): RoleTab {
  if (raw === "buying" || raw === "buyer") return "buying";
  if (raw === "selling" || raw === "seller") return "selling";
  return "";
}

const PAGE_SIZE = 25;

export function UnifiedTransactionsView({
  initialRole,
}: UnifiedTransactionsViewProps) {
  const router = useRouter();
  const session = useOptionalAccount();
  const user = session?.user;

  const [role, setRole] = useState<RoleTab>(() => normalizeRole(initialRole));
  const [phaseFilter, setPhaseFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [onlyActionNeeded, setOnlyActionNeeded] = useState(false);
  const [page, setPage] = useState(0);

  const [deals, setDeals] = useState<LiveDealSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setRole(normalizeRole(initialRole));
  }, [initialRole]);

  const loadDeals = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const fromUnix = fromDate
        ? Math.floor(new Date(`${fromDate}T00:00:00`).getTime() / 1000)
        : undefined;
      const toUnix = toDate
        ? Math.floor(new Date(`${toDate}T23:59:59`).getTime() / 1000)
        : undefined;
      const trimmedSearch = submittedSearch.trim();
      const looksLikeExactId = /^[a-zA-Z0-9_-]{16,}$/.test(trimmedSearch);

      const list = await escrowService.listDeals({
        role: role || undefined,
        phase: phaseFilter !== "ALL" ? phaseFilter : undefined,
        id: looksLikeExactId ? trimmedSearch : undefined,
        from: fromUnix,
        to: toUnix,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      setDeals(list);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải danh sách giao dịch."
      );
    } finally {
      setLoading(false);
    }
  }, [role, phaseFilter, submittedSearch, fromDate, toDate, page]);

  useEffect(() => {
    void loadDeals();
  }, [loadDeals]);

  const handleRoleChange = (nextRole: RoleTab) => {
    setRole(nextRole);
    setPage(0);
    router.replace(
      nextRole
        ? VPAY_ROUTES.APP_TRANSACTIONS(nextRole)
        : VPAY_ROUTES.APP_TRANSACTIONS(),
      { scroll: false }
    );
  };

  const visibleDeals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deals.filter((deal) => {
      if (onlyActionNeeded && !needsUserAction(deal, walletForDeal(user, deal)).urgent) {
        return false;
      }
      if (q) {
        const hay = [
          deal.id,
          deal.terms.title,
          deal.buyer ?? "",
          deal.seller,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [deals, onlyActionNeeded, searchQuery, user]);

  const urgentCount = useMemo(
    () => deals.filter((d) => needsUserAction(d, walletForDeal(user, d)).urgent).length,
    [deals, user]
  );

  return (
    <div className="space-y-6">
      {/* Header Actions */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface-low p-1">
          {(
            [
              { id: "", label: "Tất cả" },
              { id: "buying", label: "Đang mua" },
              { id: "selling", label: "Đang bán" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.label}
              type="button"
              onClick={() => handleRoleChange(tab.id)}
              className={cn(
                "rounded-md px-3.5 py-1.5 text-xs font-semibold transition-all",
                role === tab.id
                  ? "bg-primary text-white shadow-sm"
                  : "text-vpay-muted hover:text-vpay-ink"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadDeals()}
            disabled={loading}
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            Đồng bộ
          </Button>
          <Button asChild variant="accent" size="sm">
            <Link href={VPAY_ROUTES.APP_TX_NEW}>
              <PlusCircle className="h-4 w-4" />
              Tạo giao dịch mới
            </Link>
          </Button>
        </div>
      </div>

      {/* Urgent Notice */}
      {urgentCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-50/60 px-4 py-3 text-xs">
          <div className="flex items-center gap-2 font-medium text-amber-950">
            <AlertTriangle className="h-4 w-4 text-amber-700" />
            <span>
              Có <strong>{urgentCount}</strong> giao dịch trong trang này đang
              chờ thao tác của bạn.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-amber-900">Chỉ hiện giao dịch cần xử lý</span>
            <Switch
              checked={onlyActionNeeded}
              onCheckedChange={setOnlyActionNeeded}
              aria-label="Chỉ hiện giao dịch cần xử lý"
            />
          </div>
        </div>
      )}

      {/* Filter Card & Table */}
      <Card>
        <CardHeader className="space-y-4 border-b border-border pb-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSubmittedSearch(searchQuery);
              setPage(0);
            }}
            className="grid grid-cols-1 gap-3 md:grid-cols-12"
          >
            <div className="relative md:col-span-4">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-vpay-muted" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo mã giao dịch hoặc tên hàng hóa..."
                className="pl-9"
              />
            </div>

            <div className="md:col-span-3">
              <Select
                value={phaseFilter}
                onValueChange={(v) => {
                  setPhaseFilter(v);
                  setPage(0);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Mọi trạng thái" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Mọi trạng thái (15 pha)</SelectItem>
                  {ALL_LIVE_PHASES.map((phase) => (
                    <SelectItem key={phase} value={phase}>
                      {getLiveLabel(phase)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-2">
              <Input
                type="date"
                aria-label="Từ ngày"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(0);
                }}
              />
            </div>

            <div className="md:col-span-2">
              <Input
                type="date"
                aria-label="Đến ngày"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(0);
                }}
              />
            </div>

            <div className="md:col-span-1">
              <Button type="submit" variant="default" className="w-full">
                Lọc
              </Button>
            </div>
          </form>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <div className="p-6">
              <StateDisplay variant="loading" />
            </div>
          ) : error ? (
            <div className="p-6">
              <StateDisplay
                variant="error"
                description={error}
                onAction={() => void loadDeals()}
              />
            </div>
          ) : visibleDeals.length === 0 ? (
            <div className="p-6">
              <StateDisplay
                variant="empty"
                compact
                title="Không tìm thấy giao dịch phù hợp"
                description="Thử xóa bộ lọc trạng thái, khoảng ngày hoặc tạo giao dịch ký quỹ USDC / XLM mới."
                actionLabel="Đặt lại bộ lọc"
                onAction={() => {
                  setPhaseFilter("ALL");
                  setSearchQuery("");
                  setSubmittedSearch("");
                  setFromDate("");
                  setToDate("");
                  setOnlyActionNeeded(false);
                  setPage(0);
                }}
              />
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Hàng hóa &amp; Mã</TableHead>
                    <TableHead>Vai trò</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead>Hạn xử lý</TableHead>
                    <TableHead className="text-right">Giá trị ký quỹ</TableHead>
                    <TableHead className="text-right">Hành động</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleDeals.map((deal) => {
                    const roleType = getDealRoleForAddress(deal, walletForDeal(user, deal));
                    const cta = needsUserAction(deal, walletForDeal(user, deal));
                    const deadline = getDealActiveDeadline(deal);

                    return (
                      <TableRow key={deal.id}>
                        <TableCell>
                          <Link
                            href={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}
                            className="block space-y-0.5 hover:underline"
                          >
                            <div className="font-semibold text-vpay-ink">
                              {deal.terms.title}
                            </div>
                            <div className="font-mono-tabular text-[11px] text-vpay-muted">
                              #{truncateMiddle(deal.id, 8, 5)} • Tạo{" "}
                              {formatUnixTimestampVi(deal.created)}
                            </div>
                          </Link>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={roleType === "SELLER" ? "secondary" : "info"}
                            className="gap-1 text-[11px]"
                          >
                            {roleType === "SELLER" ? (
                              <ArrowUpRight className="h-3 w-3" />
                            ) : (
                              <ArrowDownLeft className="h-3 w-3" />
                            )}
                            {roleType === "SELLER"
                              ? "Người bán"
                              : roleType === "BUYER"
                                ? "Người mua"
                                : "Liên quan"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={deal.phase} />
                        </TableCell>
                        <TableCell className="font-mono-tabular text-xs text-vpay-muted">
                          {deadline && !isFinalEscrowPhase(deal.phase)
                            ? formatUnixTimestampVi(deadline)
                            : "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          <EscrowAmount
                            amount={getDealPrincipalMinor(deal)}
                            asset={getDealAsset(deal)}
                            vndAmount={getDealVndInfo(deal).vndAmount}
                            vndLabelMode={getDealVndInfo(deal).mode}
                            size="sm"
                            className="items-end"
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              asChild
                              size="sm"
                              variant={cta.urgent ? "accent" : "outline"}
                            >
                              <Link href={cta.href}>{cta.ctaLabel}</Link>
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-vpay-muted">
                <span>
                  Trang {page + 1} • Hiển thị {visibleDeals.length} giao dịch
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Trang trước
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={deals.length < PAGE_SIZE}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Trang sau
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
