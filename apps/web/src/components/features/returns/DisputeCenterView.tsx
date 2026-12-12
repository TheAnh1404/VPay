"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Lock,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Users,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import {
  getErrorMessage,
  isDisputePhase,
  isTerminalPhase,
} from "@/components/features/returns/dispute-flow-helpers";
import type { LiveDealSummary } from "@/types/vpay";

type DisputeTabKey =
  | "ALL"
  | "DISPUTED"
  | "RETURN_FLOW"
  | "RETURN_DISPUTED"
  | "RESOLVED";

const TAB_CONFIG: Array<{
  key: DisputeTabKey;
  label: string;
  description: string;
}> = [
  {
    key: "ALL",
    label: "Tất cả vụ việc",
    description: "Toàn bộ giao dịch đã hoặc đang phát sinh khiếu nại và phân xử",
  },
  {
    key: "DISPUTED",
    label: "Đang phân xử",
    description: "Hồ sơ ở trạng thái Disputed đang chờ bổ sung chứng cứ hoặc phán quyết",
  },
  {
    key: "RETURN_FLOW",
    label: "Hoàn trả hàng",
    description: "Hồ sơ đang ở giai đoạn gửi trả hàng (ReturnRequired / ReturnInspect)",
  },
  {
    key: "RETURN_DISPUTED",
    label: "Tái phân xử",
    description: "Khiếu nại thứ cấp liên quan hàng hoàn (ReturnDisputed)",
  },
  {
    key: "RESOLVED",
    label: "Đã quyết toán",
    description: "Vụ việc đã tất toán on-chain (Released / Refunded / Split)",
  },
];

function matchesTab(deal: LiveDealSummary, tab: DisputeTabKey): boolean {
  switch (tab) {
    case "ALL":
      return true;
    case "DISPUTED":
      return deal.phase === "Disputed";
    case "RETURN_FLOW":
      return (
        deal.phase === "ReturnRequired" || deal.phase === "ReturnInspect"
      );
    case "RETURN_DISPUTED":
      return deal.phase === "ReturnDisputed";
    case "RESOLVED":
      return isTerminalPhase(deal.phase);
  }
}

export function DisputeCenterView() {
  const { user } = useAccount();
  const [deals, setDeals] = useState<LiveDealSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DisputeTabKey>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const loadCases = useCallback(async () => {
    setError(null);
    try {
      const rows = await escrowService.listDeals({ cases: true });
      setDeals(rows);
    } catch (err) {
      setError(getErrorMessage(err, "Không thể tải danh sách khiếu nại."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCases();
  }, [loadCases]);

  const tabCounts = useMemo(() => {
    const counts: Record<DisputeTabKey, number> = {
      ALL: 0,
      DISPUTED: 0,
      RETURN_FLOW: 0,
      RETURN_DISPUTED: 0,
      RESOLVED: 0,
    };
    for (const d of deals) {
      for (const tab of TAB_CONFIG) {
        if (matchesTab(d, tab.key)) counts[tab.key] += 1;
      }
    }
    return counts;
  }, [deals]);

  const filteredDeals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deals.filter((d) => {
      if (!matchesTab(d, activeTab)) return false;
      if (!q) return true;
      return (
        d.id.toLowerCase().includes(q) ||
        d.terms.title.toLowerCase().includes(q) ||
        (d.buyer ?? "").toLowerCase().includes(q) ||
        d.seller.toLowerCase().includes(q)
      );
    });
  }, [deals, activeTab, searchQuery]);

  const activeFrozenByAsset = useMemo(() => {
    let usdc = 0n;
    let xlm = 0n;
    for (const d of deals) {
      if (!isDisputePhase(d.phase)) continue;
      const amt = BigInt(getDealPrincipalMinor(d));
      if (getDealAsset(d) === "USDC") usdc += amt;
      else xlm += amt;
    }
    return { usdc: usdc.toString(), xlm: xlm.toString() };
  }, [deals]);

  const activeTabMeta = TAB_CONFIG.find((t) => t.key === activeTab)!;

  if (loading) {
    return <StateDisplay variant="loading" />;
  }

  if (error) {
    return (
      <StateDisplay
        variant="error"
        description={error}
        onAction={() => {
          setLoading(true);
          void loadCases();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface-lowest p-5 shadow-card lg:flex-row lg:items-center">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-vpay-charcoal text-vpay-lime">
              <Scale className="h-3.5 w-3.5" />
              Trung tâm Tranh chấp & Hoàn hàng
            </Badge>
            <Badge variant="emerald">
              <Lock className="h-3 w-3" />
              Ký quỹ Soroban USDC / XLM
            </Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-vpay-ink">
            Quản lý Khiếu nại, Chứng cứ & Hoàn trả hàng
          </h1>
          <p className="max-w-2xl text-sm text-vpay-muted">
            Theo dõi toàn bộ hồ sơ tranh chấp của bạn, bổ sung tệp chứng cứ SHA-256,
            phản hồi giải trình và thực hiện quy trình hoàn trả hàng trên Stellar Testnet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={() => void loadCases()}
          >
            <RefreshCw className="h-4 w-4" />
            Làm mới
          </Button>
          <Button variant="outline" asChild>
            <Link href={VPAY_ROUTES.APP_JURY}>
              <Users className="h-4 w-4 text-vpay-emerald" />
              Hội đồng Cộng đồng
            </Link>
          </Button>
          <Button variant="accent" asChild>
            <Link href={VPAY_ROUTES.APP_TRANSACTIONS()}>
              Chọn giao dịch để khiếu nại
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Tổng hồ sơ
              </span>
              <AlertTriangle className="h-4 w-4 text-vpay-danger" />
            </div>
            <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-ink">
              {tabCounts.ALL} hồ sơ
            </div>
            <p className="mt-1 text-xs text-vpay-muted">
              Đã và đang qua quy trình phân xử
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Đang phân xử
              </span>
              <Scale className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-ink">
              {tabCounts.DISPUTED + tabCounts.RETURN_DISPUTED} hồ sơ
            </div>
            <p className="mt-1 text-xs text-vpay-muted">
              Khóa giải ngân chờ trọng tài viên
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Luồng hoàn hàng
              </span>
              <RotateCcw className="h-4 w-4 text-vpay-emerald" />
            </div>
            <div className="mt-2 font-mono-tabular text-2xl font-bold text-vpay-ink">
              {tabCounts.RETURN_FLOW} hồ sơ
            </div>
            <p className="mt-1 text-xs text-vpay-muted">
              ReturnRequired / ReturnInspect
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Quỹ đang đóng băng
              </span>
              <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
            </div>
            <div className="mt-2">
              <EscrowAmount
                amount={activeFrozenByAsset.usdc}
                asset="USDC"
                size="lg"
              />
              {BigInt(activeFrozenByAsset.xlm) > 0n && (
                <div className="mt-1 font-mono-tabular text-xs text-vpay-muted">
                  Legacy:{" "}
                  {formatAssetFromBaseUnits(activeFrozenByAsset.xlm, "XLM", {
                    showUnit: true,
                  })}
                </div>
              )}
            </div>
            <p className="mt-1 text-xs text-vpay-muted">
              Bảo vệ trong hợp đồng Soroban
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filter Tabs + Search + Table */}
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <div>
              <CardTitle className="text-base">{activeTabMeta.label}</CardTitle>
              <CardDescription>{activeTabMeta.description}</CardDescription>
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm mã giao dịch hoặc tên hàng..."
                className="pl-9"
              />
            </div>
          </div>

          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as DisputeTabKey)}
          >
            <TabsList className="h-auto flex-wrap justify-start gap-1">
              {TAB_CONFIG.map((tab) => (
                <TabsTrigger key={tab.key} value={tab.key} className="gap-1.5">
                  <span>{tab.label}</span>
                  <span className="rounded bg-surface-container px-1.5 py-0.5 font-mono-tabular text-[10px]">
                    {tabCounts[tab.key]}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardHeader>

        <CardContent>
          {filteredDeals.length === 0 ? (
            <StateDisplay
              variant="empty"
              compact
              title="Chưa có hồ sơ khiếu nại phù hợp"
              description="Bạn chưa có giao dịch tranh chấp nào trong mục này. Khi phát sinh sự cố ở giao dịch đã ký quỹ, hãy mở khiếu nại từ trang chi tiết giao dịch."
              actionLabel="Xem danh sách giao dịch"
              actionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mã giao dịch</TableHead>
                    <TableHead>Sản phẩm / Vai trò</TableHead>
                    <TableHead>Giá trị ký quỹ</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead>Hạn xử lý</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredDeals.map((deal) => {
                    const isSeller = deal.seller === walletForDeal(user, deal);
                    const countdown = getUnixCountdownParts(deal.deadline);
                    return (
                      <TableRow key={deal.id}>
                        <TableCell>
                          <Link
                            href={VPAY_ROUTES.APP_DISPUTE_DETAIL(deal.id)}
                            className="font-mono-tabular font-semibold text-vpay-ink hover:text-vpay-emerald hover:underline"
                          >
                            {truncateMiddle(deal.id, 6, 4)}
                          </Link>
                          <div className="mt-0.5 font-mono-tabular text-[11px] text-vpay-muted">
                            Rev #{deal.revision}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="max-w-xs truncate font-medium text-vpay-ink">
                            {deal.terms.title}
                          </div>
                          <div className="mt-0.5 text-xs text-vpay-muted">
                            Vai trò của bạn:{" "}
                            <span className="font-medium text-vpay-ink">
                              {isSeller ? "Người bán" : "Người mua"}
                            </span>
                            {deal.assigned && (
                              <> • Trọng tài: {truncateMiddle(deal.assigned, 5, 4)}</>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <EscrowAmount
                            amount={getDealPrincipalMinor(deal)}
                            asset={getDealAsset(deal)}
                            vndAmount={getDealVndInfo(deal).vndAmount}
                            vndLabelMode={getDealVndInfo(deal).mode}
                            size="sm"
                          />
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={deal.phase} />
                        </TableCell>
                        <TableCell>
                          {isTerminalPhase(deal.phase) ? (
                            <span className="text-xs text-vpay-muted">Đã tất toán</span>
                          ) : deal.deadline ? (
                            <div className="space-y-0.5 text-xs">
                              <div className="inline-flex items-center gap-1 font-mono-tabular font-medium text-vpay-ink">
                                <Clock className="h-3.5 w-3.5 text-vpay-muted" />
                                {countdown.expired ? "Đến hạn" : countdown.label}
                              </div>
                              <div className="text-[11px] text-vpay-muted">
                                {formatUnixTimestampVi(deal.deadline)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-vpay-muted">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button variant="outline" size="sm" asChild>
                            <Link href={VPAY_ROUTES.APP_DISPUTE_DETAIL(deal.id)}>
                              Mở hồ sơ
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
