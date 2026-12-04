"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, History, RefreshCw, Search } from "lucide-react";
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
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { getDealAsset } from "@/components/features/transactions/transaction-helpers";
import {
  extractDecisionSummary,
  useArbitrationCases,
} from "@/components/features/arb-ops/arb-ops-data";
import { isTerminalPhase } from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { useWalletAccount } from "@/components/live/session";

export function ArbitrationHistoryView() {
  const { user } = useWalletAccount();
  const { rows, loading, error, refresh } = useArbitrationCases(user.address);
  const [search, setSearch] = useState("");

  const resolvedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => isTerminalPhase(r.summary.phase))
      .filter((r) => {
        if (!q) return true;
        return (
          r.summary.id.toLowerCase().includes(q) ||
          (r.order?.terms.title ?? "").toLowerCase().includes(q)
        );
      });
  }, [rows, search]);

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
    <Card>
      <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4 text-vpay-emerald" />
            Lịch sử phán quyết đã tất toán ({resolvedRows.length})
          </CardTitle>
          <CardDescription>
            Tổng hợp các hồ sơ được phân công đã hoàn tất quyết toán trên sổ cái Stellar
          </CardDescription>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã giao dịch..."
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

      <CardContent>
        {resolvedRows.length === 0 ? (
          <StateDisplay
            variant="empty"
            compact
            title="Chưa có phán quyết nào đã tất toán"
            description="Các hồ sơ đã chuyển sang Released, Refunded hoặc Split sẽ được lưu trữ tại đây."
          />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mã hồ sơ</TableHead>
                  <TableHead>Sản phẩm</TableHead>
                  <TableHead>Trạng thái cuối</TableHead>
                  <TableHead>Trả Người mua</TableHead>
                  <TableHead>Trả Người bán</TableHead>
                  <TableHead>Biên nhận Stellar</TableHead>
                  <TableHead>Thời điểm</TableHead>
                  <TableHead className="text-right">Chi tiết</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {resolvedRows.map((item) => {
                  const decision = item.order
                    ? extractDecisionSummary(item.order)
                    : null;
                  return (
                    <TableRow key={item.summary.id}>
                      <TableCell className="font-mono-tabular font-semibold">
                        {truncateMiddle(item.summary.id, 6, 4)}
                      </TableCell>
                      <TableCell className="max-w-xs truncate font-medium">
                        {item.order?.terms.title ?? "—"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={item.summary.phase} />
                      </TableCell>
                      <TableCell>
                        {item.order ? (
                          <EscrowAmount
                            amount={
                              item.order.financial.allocatedBuyerMinor ??
                              item.order.financial.paidBuyerStroops
                            }
                            asset={getDealAsset(item.order)}
                            size="sm"
                          />
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell>
                        {item.order ? (
                          <EscrowAmount
                            amount={
                              item.order.financial.allocatedSellerMinor ??
                              item.order.financial.paidSellerStroops
                            }
                            asset={getDealAsset(item.order)}
                            size="sm"
                          />
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell>
                        {decision?.txHash ? (
                          <StellarTxBadge hash={decision.txHash} label="Tx" />
                        ) : (
                          <span className="text-xs text-vpay-muted">—</span>
                        )}
                      </TableCell>
                      <TableCell className="font-mono-tabular text-xs text-vpay-muted">
                        {decision?.decidedAt
                          ? formatUnixTimestampVi(decision.decidedAt)
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" asChild>
                          <Link
                            href={VPAY_ROUTES.ARBITRATION_CASE(item.summary.id)}
                          >
                            Xem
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
  );
}
