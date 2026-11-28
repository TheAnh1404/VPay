"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RefreshCw, ScrollText, Search } from "lucide-react";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { getErrorMessage } from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { label as phaseLabel } from "@/components/live/model";
import type { LiveActivity } from "@/types/vpay";

export function AdminLogsView() {
  const [events, setEvents] = useState<LiveActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [scopeFilter, setScopeFilter] = useState<"ALL" | "parties" | "staff">(
    "ALL"
  );

  const loadAudit = useCallback(async () => {
    try {
      const rows = await escrowService.admin.getAuditLog();
      setEvents(rows);
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, "Không thể tải nhật ký kiểm toán."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAudit();
    const timer = setInterval(() => void loadAudit(), 20000);
    return () => clearInterval(timer);
  }, [loadAudit]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (scopeFilter !== "ALL" && ev.scope !== scopeFilter) return false;
      if (!q) return true;
      return (
        ev.kind.toLowerCase().includes(q) ||
        (ev.deal ?? "").toLowerCase().includes(q) ||
        ev.actor.toLowerCase().includes(q) ||
        ev.body.toLowerCase().includes(q)
      );
    });
  }, [events, search, scopeFilter]);

  if (loading) return <StateDisplay variant="loading" />;

  if (error) {
    return (
      <StateDisplay
        variant="error"
        description={error}
        onAction={() => void loadAudit()}
      />
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <ScrollText className="h-4 w-4 text-vpay-emerald" />
            Nhật ký kiểm toán toàn hệ thống ({filtered.length})
          </CardTitle>
          <CardDescription>
            500 sự kiện gần nhất từ <code className="font-mono-tabular">/api/v1/admin/audit</code>{" "}
            (bao gồm cả <code className="font-mono-tabular">parties</code> và{" "}
            <code className="font-mono-tabular">staff</code>).
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm loại, deal, ví, nội dung..."
              className="pl-9"
            />
          </div>

          <Select
            value={scopeFilter}
            onValueChange={(v) =>
              setScopeFilter(v as "ALL" | "parties" | "staff")
            }
          >
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Tất cả scope</SelectItem>
              <SelectItem value="parties">parties</SelectItem>
              <SelectItem value="staff">staff</SelectItem>
            </SelectContent>
          </Select>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadAudit()}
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
            title="Chưa có nhật ký phù hợp"
            description="Không có sự kiện nào khớp với từ khóa hoặc bộ lọc."
          />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Thời điểm</TableHead>
                  <TableHead>Loại sự kiện</TableHead>
                  <TableHead>Scope</TableHead>
                  <TableHead>Giao dịch</TableHead>
                  <TableHead>Tác nhân</TableHead>
                  <TableHead>Chi tiết payload</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((ev) => (
                  <TableRow key={ev.id}>
                    <TableCell className="whitespace-nowrap font-mono-tabular text-xs text-vpay-muted">
                      {formatUnixTimestampVi(ev.at)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          ev.kind === "Denied" ? "destructive" : "secondary"
                        }
                      >
                        {phaseLabel(ev.kind)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{ev.scope}</Badge>
                    </TableCell>
                    <TableCell className="font-mono-tabular text-xs">
                      {ev.deal ? (
                        <Link
                          href={VPAY_ROUTES.ADMIN_TX_DETAIL(ev.deal)}
                          className="font-semibold text-vpay-emerald hover:underline"
                        >
                          {truncateMiddle(ev.deal, 6, 4)}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="font-mono-tabular text-xs text-vpay-muted">
                      {ev.actor ? truncateMiddle(ev.actor, 6, 4) : "system"}
                    </TableCell>
                    <TableCell className="max-w-md break-all font-mono-tabular text-[11px] text-vpay-muted">
                      {ev.body}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
