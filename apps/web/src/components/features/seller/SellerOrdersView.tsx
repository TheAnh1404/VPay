"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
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
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
  isDisputeEscrowPhase,
  isFinalEscrowPhase,
  needsUserAction,
  shortenAddress,
} from "@/components/features/transactions/transaction-helpers";
import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { escrowService } from "@/services/escrow.service";
import type { LiveDealSummary } from "@/types/vpay";

type PipelineTab =
  | "ALL"
  | "AWAITING"
  | "FUNDED"
  | "SHIPPED"
  | "INSPECTING"
  | "DISPUTED"
  | "FINAL";

function matchesPipeline(phase: string, tab: PipelineTab): boolean {
  switch (tab) {
    case "ALL":
      return true;
    case "AWAITING":
      return ["AwaitingBuyer", "Reserved", "Processing"].includes(phase);
    case "FUNDED":
      return ["Funded", "CancelPending"].includes(phase);
    case "SHIPPED":
      return phase === "Shipped";
    case "INSPECTING":
      return phase === "Inspecting";
    case "DISPUTED":
      return isDisputeEscrowPhase(phase);
    case "FINAL":
      return isFinalEscrowPhase(phase);
  }
}

export function SellerOrdersView() {
  const session = useOptionalAccount();
  const user = session?.user;

  const [orders, setOrders] = useState<LiveDealSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pipelineTab, setPipelineTab] = useState<PipelineTab>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await escrowService.listDeals({ role: "selling", limit: 100 });
      setOrders(list);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải danh sách đơn bán hàng."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const counts = useMemo(
    () => ({
      ALL: orders.length,
      AWAITING: orders.filter((o) => matchesPipeline(o.phase, "AWAITING")).length,
      FUNDED: orders.filter((o) => matchesPipeline(o.phase, "FUNDED")).length,
      SHIPPED: orders.filter((o) => matchesPipeline(o.phase, "SHIPPED")).length,
      INSPECTING: orders.filter((o) => matchesPipeline(o.phase, "INSPECTING"))
        .length,
      DISPUTED: orders.filter((o) => matchesPipeline(o.phase, "DISPUTED")).length,
      FINAL: orders.filter((o) => matchesPipeline(o.phase, "FINAL")).length,
    }),
    [orders]
  );

  const kpis = useMemo(() => {
    let lockedUsdc = 0n;
    let lockedXlm = 0n;
    let inspectingUsdc = 0n;
    let inspectingXlm = 0n;
    let lockedCount = 0;

    for (const o of orders) {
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
      if (o.phase === "Inspecting") {
        if (asset === "USDC") inspectingUsdc += amt;
        else inspectingXlm += amt;
      }
    }

    return {
      lockedUsdc: String(lockedUsdc),
      lockedXlm: String(lockedXlm),
      lockedCount,
      inspectingUsdc: String(inspectingUsdc),
      inspectingXlm: String(inspectingXlm),
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((deal) => {
      if (!matchesPipeline(deal.phase, pipelineTab)) return false;
      if (q) {
        const hay = [deal.id, deal.terms.title, deal.buyer ?? ""]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, pipelineTab, searchQuery]);

  const handleExportCsv = () => {
    const headers = [
      "DealId",
      "Title",
      "BuyerAddress",
      "Asset",
      "Amount",
      "QuotedVND",
      "Phase",
      "CreatedAt",
    ];
    const rows = filteredOrders.map((o) => {
      const asset = getDealAsset(o);
      const minor = getDealPrincipalMinor(o);
      const vnd = getDealVndInfo(o).vndAmount ?? "";
      return [
        o.id,
        `"${o.terms.title.replace(/"/g, '""')}"`,
        o.buyer ?? "Chua tham gia",
        asset,
        formatAssetFromBaseUnits(minor, asset),
        vnd,
        o.phase,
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
    a.download = "vpay-seller-orders.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return <StateDisplay variant="loading" />;
  }

  if (error) {
    return (
      <StateDisplay
        variant="error"
        title="Không thể tải đơn bán hàng"
        description={error}
        onAction={() => void loadOrders()}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Actions */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="emerald" className="gap-1.5">
            <span className="h-2 w-2 rounded-full bg-vpay-emerald" />
            Stellar Testnet • Phí nền tảng 0 XLM
          </Badge>
          <span className="text-xs text-vpay-muted">
            {orders.length} đơn hàng bạn là Người bán
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadOrders()}
          >
            <RefreshCw className="h-4 w-4" />
            Làm mới
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={filteredOrders.length === 0}
          >
            <Download className="h-4 w-4" />
            Xuất CSV
          </Button>
          <Button asChild variant="accent" size="sm">
            <Link href={VPAY_ROUTES.APP_CREATE_ESCROW}>
              <PlusCircle className="h-4 w-4" />
              Tạo đơn ký quỹ mới
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={VPAY_ROUTES.APP_SELLER_REPORT}>Báo cáo bán hàng</Link>
          </Button>
        </div>
      </div>

      {/* 4 Stat KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="flex flex-col justify-between gap-3 p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Tổng ký quỹ đang khóa
              </span>
              <Lock className="h-4 w-4 text-vpay-ink" />
            </div>
            <EscrowAmount amount={kpis.lockedUsdc} asset="USDC" size="lg" />
            {BigInt(kpis.lockedXlm) > 0n && (
              <div className="text-[11px] text-vpay-muted">
                Legacy:{" "}
                {formatAssetFromBaseUnits(kpis.lockedXlm, "XLM", {
                  showUnit: true,
                })}
              </div>
            )}
            <div className="text-xs text-vpay-muted">
              <strong className="text-vpay-ink">{kpis.lockedCount} đơn</strong>{" "}
              đang khóa trên Soroban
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
            <div className="flex items-baseline gap-2">
              <span className="font-mono-tabular text-2xl font-bold text-vpay-ink">
                {String(counts.FUNDED).padStart(2, "0")}
              </span>
              {counts.FUNDED > 0 && (
                <Badge variant="warning">Cần khai vận đơn</Badge>
              )}
            </div>
            <div className="text-xs text-vpay-muted">
              Khai mã vận đơn trong hạn ship_window
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col justify-between gap-3 p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Đang trong hậu kiểm
              </span>
              <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
            </div>
            <EscrowAmount amount={kpis.inspectingUsdc} asset="USDC" size="lg" />
            {BigInt(kpis.inspectingXlm) > 0n && (
              <div className="text-[11px] text-vpay-muted">
                Legacy:{" "}
                {formatAssetFromBaseUnits(kpis.inspectingXlm, "XLM", {
                  showUnit: true,
                })}
              </div>
            )}
            <div className="text-xs text-vpay-muted">
              {counts.INSPECTING} đơn người mua đang kiểm tra
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col justify-between gap-3 p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Khiếu nại / Hoàn hàng
              </span>
              <Scale className="h-4 w-4 text-vpay-danger" />
            </div>
            <div className="font-mono-tabular text-2xl font-bold text-vpay-danger">
              {String(counts.DISPUTED).padStart(2, "0")} đơn
            </div>
            <div className="text-xs text-vpay-muted">
              Cần theo dõi chứng cứ &amp; phản hồi
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Pipeline Tabs & Table */}
      <Card>
        <CardHeader className="space-y-4 border-b border-border pb-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "ALL", label: "Tất cả", count: counts.ALL },
                {
                  id: "AWAITING",
                  label: "Chờ người mua",
                  count: counts.AWAITING,
                },
                {
                  id: "FUNDED",
                  label: "Đã ký quỹ — Gửi hàng",
                  count: counts.FUNDED,
                },
                { id: "SHIPPED", label: "Đang giao", count: counts.SHIPPED },
                {
                  id: "INSPECTING",
                  label: "Hậu kiểm",
                  count: counts.INSPECTING,
                },
                {
                  id: "DISPUTED",
                  label: "Tranh chấp",
                  count: counts.DISPUTED,
                },
                { id: "FINAL", label: "Đã kết thúc", count: counts.FINAL },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPipelineTab(tab.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all",
                  pipelineTab === tab.id
                    ? "border-primary bg-primary text-white"
                    : "border-border bg-surface-lowest text-vpay-muted hover:text-vpay-ink"
                )}
              >
                <span>{tab.label}</span>
                <span className="rounded bg-black/10 px-1.5 py-0.5 font-mono-tabular text-[10px]">
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-vpay-muted" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo mã giao dịch, tên hàng hoặc địa chỉ người mua..."
              className="pl-9"
            />
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {filteredOrders.length === 0 ? (
            <div className="p-6">
              <StateDisplay
                variant="empty"
                compact
                title="Không có đơn bán nào khớp bộ lọc"
                description="Tạo giao dịch bán hàng mới hoặc chuyển sang tab Tất cả để xem toàn bộ đơn."
                actionLabel="Tạo giao dịch mới"
                actionHref={VPAY_ROUTES.APP_CREATE_ESCROW}
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Sản phẩm &amp; Mã đơn</TableHead>
                  <TableHead>Người mua</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead className="text-right">Giá trị</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredOrders.map((deal) => {
                  const cta = needsUserAction(deal, walletForDeal(user, deal) ?? deal.seller);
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
                            #{truncateMiddle(deal.id, 8, 5)} •{" "}
                            {formatUnixTimestampVi(deal.created)}
                          </div>
                        </Link>
                      </TableCell>
                      <TableCell className="font-mono-tabular text-xs text-vpay-muted">
                        {deal.buyer ? (
                          <span className="inline-flex items-center gap-1 text-vpay-ink">
                            <CheckCircle2 className="h-3.5 w-3.5 text-vpay-emerald" />
                            {shortenAddress(deal.buyer)}
                          </span>
                        ) : (
                          "Chưa tham gia"
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={deal.phase} />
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
                        <Button
                          asChild
                          size="sm"
                          variant={cta.urgent ? "accent" : "outline"}
                        >
                          <Link href={cta.href}>{cta.ctaLabel}</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
