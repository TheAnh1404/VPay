"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Download,
  Lock,
  Package,
  PlusCircle,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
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
import { useOptionalAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import { Pagination } from "@/components/shared/Pagination";
import { ResponsiveTable, type ResponsiveTableColumn } from "@/components/shared/ResponsiveTable";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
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
  isDisputeEscrowPhase,
  isFinalEscrowPhase,
  needsUserAction,
} from "@/components/features/transactions/transaction-helpers";
import { errorMessage } from "@/lib/errors";
import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { phaseLabel, TERMS } from "@/lib/terminology";
import { cn } from "@/lib/utils";
import { escrowService } from "@/services/escrow.service";
import type { LiveDealSummary } from "@/types/vpay";

interface UnifiedTransactionsViewProps {
  initialRole?: string;
}

type RoleTab = "all" | "buying" | "selling";

function normalizeRole(raw?: string): RoleTab {
  if (raw === "buying" || raw === "buyer") return "buying";
  if (raw === "selling" || raw === "seller") return "selling";
  return "all";
}

const PAGE_SIZE = 20;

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
  const [page, setPage] = useState(1);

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
        role: role === "all" ? undefined : role,
        phase: phaseFilter !== "ALL" ? phaseFilter : undefined,
        id: looksLikeExactId ? trimmedSearch : undefined,
        from: fromUnix,
        to: toUnix,
        limit: 200,
        offset: 0,
      });
      setDeals(list);
    } catch (err) {
      setError(errorMessage(err, "Không thể tải danh sách giao dịch."));
    } finally {
      setLoading(false);
    }
  }, [role, phaseFilter, submittedSearch, fromDate, toDate]);

  useEffect(() => {
    void loadDeals();
  }, [loadDeals]);

  const handleRoleChange = (nextRole: RoleTab) => {
    setRole(nextRole);
    setPage(1);
    router.replace(
      nextRole === "all"
        ? VPAY_ROUTES.APP_TRANSACTIONS()
        : VPAY_ROUTES.APP_TRANSACTIONS(nextRole),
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

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(visibleDeals.length / PAGE_SIZE));
    if (page > maxPage) setPage(maxPage);
  }, [visibleDeals.length, page]);

  const pageCount = Math.max(1, Math.ceil(visibleDeals.length / PAGE_SIZE));
  const pagedDeals = useMemo(
    () => visibleDeals.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visibleDeals, page]
  );

  const urgentCount = useMemo(
    () => deals.filter((d) => needsUserAction(d, walletForDeal(user, d)).urgent).length,
    [deals, user]
  );

  const sellerKpis = useMemo(() => {
    if (role !== "selling") return null;
    let lockedUsdc = 0n;
    let lockedXlm = 0n;
    let inspectingUsdc = 0n;
    let inspectingXlm = 0n;
    let lockedCount = 0;
    let fundedAwaitingShipCount = 0;
    let inspectingCount = 0;
    let disputedCount = 0;

    for (const o of deals) {
      const asset = getDealAsset(o);
      const amt = BigInt(getDealPrincipalMinor(o) || "0");
      if (
        [
          "Funded",
          "CancelPending",
          "Shipped",
          "Inspecting",
          "Disputed",
          "ReturnRequired",
          "ReturnInspect",
          "ReturnDisputed",
        ].includes(o.phase)
      ) {
        if (asset === "USDC") lockedUsdc += amt;
        else lockedXlm += amt;
        lockedCount++;
      }
      if (o.phase === "Funded" || o.phase === "CancelPending") {
        fundedAwaitingShipCount++;
      }
      if (o.phase === "Inspecting") {
        inspectingCount++;
        if (asset === "USDC") inspectingUsdc += amt;
        else inspectingXlm += amt;
      }
      if (isDisputeEscrowPhase(o.phase)) {
        disputedCount++;
      }
    }

    return {
      lockedUsdc: String(lockedUsdc),
      lockedXlm: String(lockedXlm),
      lockedCount,
      fundedAwaitingShipCount,
      inspectingCount,
      inspectingUsdc: String(inspectingUsdc),
      inspectingXlm: String(inspectingXlm),
      disputedCount,
    };
  }, [deals, role]);

  const handleExportCsv = () => {
    const headers = [
      "MaGiaoDich",
      "TieuDe",
      "VaiTro",
      "NguoiBan",
      "NguoiMua",
      "TaiSan",
      "GiaTri",
      "VND",
      "TrangThai",
      "NgayTao",
    ];
    const rows = visibleDeals.map((o) => {
      const asset = getDealAsset(o);
      const minor = getDealPrincipalMinor(o);
      const vnd = getDealVndInfo(o).vndAmount ?? "";
      const roleType = getDealRoleForAddress(o, walletForDeal(user, o));
      const roleLabel =
        roleType === "SELLER" ? "Nguoi ban" : roleType === "BUYER" ? "Nguoi mua" : "Lien quan";
      return [
        o.id,
        `"${o.terms.title.replace(/"/g, '""')}"`,
        roleLabel,
        o.seller,
        o.buyer ?? "Chua tham gia",
        asset,
        formatAssetFromBaseUnits(minor, asset),
        vnd,
        phaseLabel(o.phase),
        formatUnixTimestampVi(o.created),
      ];
    });
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = role === "selling" ? "vpay-don-ban.csv" : "vpay-giao-dich.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const columns: ResponsiveTableColumn<LiveDealSummary>[] = useMemo(
    () => [
      {
        key: "title",
        header: "Hàng hóa & Mã",
        cell: (deal) => (
          <Link
            href={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}
            className="block space-y-0.5 hover:underline"
          >
            <div className="font-semibold text-vpay-ink">{deal.terms.title}</div>
            <div className="font-mono-tabular text-[11px] text-vpay-muted">
              #{truncateMiddle(deal.id, 8, 5)} • Tạo {formatUnixTimestampVi(deal.created)}
            </div>
          </Link>
        ),
      },
      {
        key: "role",
        header: "Vai trò",
        cell: (deal) => {
          const roleType = getDealRoleForAddress(deal, walletForDeal(user, deal));
          return (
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
          );
        },
      },
      {
        key: "phase",
        header: "Trạng thái",
        cell: (deal) => <StatusBadge status={deal.phase} />,
      },
      {
        key: "deadline",
        header: "Hạn xử lý",
        className: "font-mono-tabular text-xs text-vpay-muted",
        cell: (deal) => {
          const deadline = getDealActiveDeadline(deal);
          return deadline && !isFinalEscrowPhase(deal.phase)
            ? formatUnixTimestampVi(deadline)
            : "—";
        },
      },
      {
        key: "amount",
        header: "Giá trị ký quỹ",
        className: "text-right",
        cell: (deal) => (
          <EscrowAmount
            amount={getDealPrincipalMinor(deal)}
            asset={getDealAsset(deal)}
            vndAmount={getDealVndInfo(deal).vndAmount}
            vndLabelMode={getDealVndInfo(deal).mode}
            size="sm"
            className="items-end"
          />
        ),
      },
      {
        key: "action",
        header: "Hành động",
        className: "text-right",
        cell: (deal) => {
          const cta = needsUserAction(deal, walletForDeal(user, deal));
          return (
            <Button
              asChild
              size="sm"
              variant={cta.urgent ? "accent" : "outline"}
              className="min-h-9"
            >
              <Link href={cta.href}>{cta.ctaLabel}</Link>
            </Button>
          );
        },
      },
    ],
    [user]
  );

  return (
    <div className="space-y-6">
      {/* Header Actions */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <SegmentedTabs<RoleTab>
          ariaLabel="Lọc theo vai trò giao dịch"
          value={role}
          onValueChange={handleRoleChange}
          size="sm"
          items={[
            { value: "all", label: "Tất cả" },
            { value: "buying", label: "Đang mua" },
            { value: "selling", label: "Đang bán" },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9"
            onClick={() => void loadDeals()}
            disabled={loading}
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            Đồng bộ
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9"
            onClick={handleExportCsv}
            disabled={visibleDeals.length === 0}
          >
            <Download className="h-4 w-4" />
            Xuất CSV
          </Button>
          {role === "selling" && (
            <Button asChild variant="outline" size="sm" className="min-h-9">
              <Link href={VPAY_ROUTES.APP_SELLER_REPORT}>
                <BarChart3 className="h-4 w-4" />
                Báo cáo bán hàng
              </Link>
            </Button>
          )}
          <Button asChild variant="accent" size="sm" className="min-h-9">
            <Link href={VPAY_ROUTES.APP_TX_NEW}>
              <PlusCircle className="h-4 w-4" />
              Tạo giao dịch mới
            </Link>
          </Button>
        </div>
      </div>

      {/* Seller KPI Summary when in Selling tab */}
      {role === "selling" && sellerKpis && !loading && !error && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card>
            <CardContent className="flex flex-col justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Tổng ký quỹ đang khóa
                </span>
                <Lock className="h-4 w-4 text-vpay-ink" />
              </div>
              <EscrowAmount amount={sellerKpis.lockedUsdc} asset="USDC" size="lg" />
              {BigInt(sellerKpis.lockedXlm) > 0n && (
                <div className="text-[11px] text-vpay-muted">
                  Hệ cũ:{" "}
                  {formatAssetFromBaseUnits(sellerKpis.lockedXlm, "XLM", {
                    showUnit: true,
                  })}
                </div>
              )}
              <div className="text-xs text-vpay-muted">
                <strong className="text-vpay-ink">{sellerKpis.lockedCount} đơn</strong>{" "}
                đang được bảo vệ ký quỹ
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-col justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Đã ký quỹ — Chờ gửi hàng
                </span>
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-vpay-lime text-vpay-lime-ink">
                  <Package className="h-4 w-4" />
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-mono-tabular text-2xl font-bold text-vpay-ink">
                  {String(sellerKpis.fundedAwaitingShipCount).padStart(2, "0")}
                </span>
                {sellerKpis.fundedAwaitingShipCount > 0 && (
                  <Badge variant="warning">Cần khai vận đơn</Badge>
                )}
              </div>
              <div className="text-xs text-vpay-muted">
                Khai báo mã vận đơn trong thời hạn gửi hàng
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-col justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Đang trong {TERMS.INSPECTION.toLowerCase()}
                </span>
                <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
              </div>
              <EscrowAmount amount={sellerKpis.inspectingUsdc} asset="USDC" size="lg" />
              {BigInt(sellerKpis.inspectingXlm) > 0n && (
                <div className="text-[11px] text-vpay-muted">
                  Hệ cũ:{" "}
                  {formatAssetFromBaseUnits(sellerKpis.inspectingXlm, "XLM", {
                    showUnit: true,
                  })}
                </div>
              )}
              <div className="text-xs text-vpay-muted">
                {sellerKpis.inspectingCount} đơn người mua đang kiểm tra
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-col justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  {TERMS.DISPUTE} / Hoàn hàng
                </span>
                <Scale className="h-4 w-4 text-vpay-danger" />
              </div>
              <div className="font-mono-tabular text-2xl font-bold text-vpay-danger">
                {String(sellerKpis.disputedCount).padStart(2, "0")} đơn
              </div>
              <div className="text-xs text-vpay-muted">
                Cần theo dõi bằng chứng &amp; phản hồi
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Urgent Notice */}
      {urgentCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-50/60 px-4 py-3 text-xs">
          <div className="flex items-center gap-2 font-medium text-amber-950">
            <AlertTriangle className="h-4 w-4 text-amber-700" />
            <span>
              Có <strong>{urgentCount}</strong> giao dịch đang chờ thao tác của bạn.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-amber-900">Chỉ hiện giao dịch cần xử lý</span>
            <Switch
              checked={onlyActionNeeded}
              onCheckedChange={(checked) => {
                setOnlyActionNeeded(checked);
                setPage(1);
              }}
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
              setPage(1);
            }}
            className="grid grid-cols-1 gap-3 md:grid-cols-12"
          >
            <div className="relative md:col-span-4">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-vpay-muted" />
              <Input
                aria-label="Tìm kiếm giao dịch theo mã hoặc tên hàng hóa"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm theo mã giao dịch hoặc tên hàng hóa..."
                className="pl-9"
              />
            </div>

            <div className="md:col-span-3">
              <Select
                value={phaseFilter}
                onValueChange={(v) => {
                  setPhaseFilter(v);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Lọc theo trạng thái giao dịch">
                  <SelectValue placeholder="Mọi trạng thái" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Mọi trạng thái</SelectItem>
                  {ALL_LIVE_PHASES.map((phase) => (
                    <SelectItem key={phase} value={phase}>
                      {phaseLabel(phase)}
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
                  setPage(1);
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
                  setPage(1);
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
                description="Thử xóa bộ lọc trạng thái, khoảng ngày hoặc tạo giao dịch ký quỹ USDC mới."
                actionLabel="Đặt lại bộ lọc"
                onAction={() => {
                  setPhaseFilter("ALL");
                  setSearchQuery("");
                  setSubmittedSearch("");
                  setFromDate("");
                  setToDate("");
                  setOnlyActionNeeded(false);
                  setPage(1);
                }}
              />
            </div>
          ) : (
            <>
              <div className="p-4 md:p-0">
                <ResponsiveTable
                  rows={pagedDeals}
                  getKey={(deal) => deal.id}
                  columns={columns}
                  mobileCard={(deal) => {
                    const roleType = getDealRoleForAddress(deal, walletForDeal(user, deal));
                    const cta = needsUserAction(deal, walletForDeal(user, deal));
                    const deadline = getDealActiveDeadline(deal);
                    return (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <Link
                            href={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}
                            className="min-w-0 flex-1 space-y-0.5 hover:underline"
                          >
                            <div className="font-semibold text-vpay-ink">
                              {deal.terms.title}
                            </div>
                            <div className="font-mono-tabular text-[11px] text-vpay-muted">
                              #{truncateMiddle(deal.id, 8, 5)} •{" "}
                              {formatUnixTimestampVi(deal.created)}
                            </div>
                          </Link>
                          <StatusBadge status={deal.phase} />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-xs">
                          <div className="space-y-1">
                            <Badge
                              variant={roleType === "SELLER" ? "secondary" : "info"}
                              className="gap-1 text-[11px]"
                            >
                              {roleType === "SELLER"
                                ? "Người bán"
                                : roleType === "BUYER"
                                  ? "Người mua"
                                  : "Liên quan"}
                            </Badge>
                            {deadline > 0 && !isFinalEscrowPhase(deal.phase) && (
                              <div className="font-mono-tabular text-[11px] text-vpay-muted">
                                Hạn: {formatUnixTimestampVi(deadline)}
                              </div>
                            )}
                          </div>
                          <EscrowAmount
                            amount={getDealPrincipalMinor(deal)}
                            asset={getDealAsset(deal)}
                            vndAmount={getDealVndInfo(deal).vndAmount}
                            vndLabelMode={getDealVndInfo(deal).mode}
                            size="sm"
                            className="items-end"
                          />
                        </div>
                        <Button
                          asChild
                          size="sm"
                          variant={cta.urgent ? "accent" : "outline"}
                          className="min-h-9 w-full"
                        >
                          <Link href={cta.href}>{cta.ctaLabel}</Link>
                        </Button>
                      </div>
                    );
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-vpay-muted">
                <span>
                  Tổng {visibleDeals.length} giao dịch
                </span>
                <Pagination
                  page={page}
                  pageCount={pageCount}
                  onPageChange={setPage}
                  className="pt-0"
                />
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
