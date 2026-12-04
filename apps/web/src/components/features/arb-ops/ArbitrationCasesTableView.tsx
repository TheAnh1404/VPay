"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, RefreshCw, Search } from "lucide-react";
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
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { useWalletAccount } from "@/components/live/session";

export function ArbitrationCasesTableView() {
  const { user } = useWalletAccount();
  const { rows, loading, error, refresh } = useArbitrationCases(user.address);
  const [search, setSearch] = useState("");
  const [includeResolved, setIncludeResolved] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (!includeResolved && isTerminalPhase(r.summary.phase)) return false;
      if (!q) return true;
      return (
        r.summary.id.toLowerCase().includes(q) ||
        (r.order?.terms.title ?? "").toLowerCase().includes(q) ||
        r.summary.phase.toLowerCase().includes(q)
      );
    });
  }, [rows, search, includeResolved]);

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
          <CardTitle className="text-base">
            Hồ sơ được phân công ({filtered.length})
          </CardTitle>
          <CardDescription>
            Dữ liệu đồng bộ trực tiếp từ <code className="font-mono-tabular">/api/v1/cases</code> và{" "}
            <code className="font-mono-tabular">/api/v1/transactions/:id</code>
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            variant={includeResolved ? "default" : "outline"}
            size="sm"
            onClick={() => setIncludeResolved((v) => !v)}
          >
            {includeResolved ? "Đang hiện cả đã đóng" : "Chỉ hồ sơ đang mở"}
          </Button>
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
        {filtered.length === 0 ? (
          <StateDisplay
            variant="empty"
            compact
            title="Chưa có hồ sơ phù hợp"
            description="Không có hồ sơ phân xử nào khớp với bộ lọc hiện tại."
          />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mã giao dịch</TableHead>
                  <TableHead>Tiêu đề</TableHead>
                  <TableHead>Giá trị ký quỹ</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead>Giai đoạn thụ lý</TableHead>
                  <TableHead>Chứng cứ</TableHead>
                  <TableHead>Hạn xử lý</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((item) => {
                  const stageMeta = getArbStageMeta(item.stage);
                  return (
                    <TableRow key={item.summary.id}>
                      <TableCell>
                        <Link
                          href={VPAY_ROUTES.ARBITRATION_CASE(item.summary.id)}
                          className="font-mono-tabular font-semibold text-vpay-ink hover:text-vpay-emerald hover:underline"
                        >
                          {truncateMiddle(item.summary.id, 6, 4)}
                        </Link>
                        <div className="font-mono-tabular text-[11px] text-vpay-muted">
                          Rev #{item.summary.revision}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-xs truncate font-medium text-vpay-ink">
                        {item.order?.terms.title ?? "—"}
                      </TableCell>
                      <TableCell>
                        {item.order ? (
                          <EscrowAmount
                            amount={getDealPrincipalMinor(item.order)}
                            asset={getDealAsset(item.order)}
                            vndAmount={getDealVndInfo(item.order).vndAmount}
                            vndLabelMode={getDealVndInfo(item.order).mode}
                            size="sm"
                          />
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={item.summary.phase} />
                      </TableCell>
                      <TableCell>
                        <Badge variant={stageMeta.badgeVariant}>
                          {stageMeta.label}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono-tabular text-xs">
                        {item.order ? `${item.order.evidence.length} tệp` : "—"}
                      </TableCell>
                      <TableCell className="font-mono-tabular text-xs text-vpay-muted">
                        {formatUnixTimestampVi(item.summary.reviewDue ?? item.summary.deadline)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" asChild>
                          <Link
                            href={VPAY_ROUTES.ARBITRATION_CASE(item.summary.id)}
                          >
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
  );
}
