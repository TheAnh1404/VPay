"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StateDisplay } from "@/components/shared/StateDisplay";
import {
  formatActivitySummary,
  getLiveLabel,
  shortenAddress,
} from "@/components/features/transactions/transaction-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import type { LiveActivity } from "@/types/vpay";

export function NotificationsClient() {
  const [items, setItems] = useState<LiveActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const [kindFilter, setKindFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const loadNotifications = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const rows = await escrowService.getNotifications();
      setItems(rows);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể tải thông báo."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications(false);
    const timer = window.setInterval(() => void loadNotifications(true), 60000);
    return () => window.clearInterval(timer);
  }, [loadNotifications]);

  const kinds = useMemo(() => {
    return Array.from(new Set(items.map((i) => i.kind)));
  }, [items]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (kindFilter !== "ALL" && item.kind !== kindFilter) return false;
      if (q) {
        const hay = [
          item.kind,
          getLiveLabel(item.kind),
          item.deal ?? "",
          item.actor,
          formatActivitySummary(item),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, kindFilter, searchQuery]);

  if (loading) {
    return <StateDisplay variant="loading" />;
  }

  if (error) {
    return (
      <StateDisplay
        variant="error"
        title="Không thể tải danh sách thông báo"
        description={error}
        onAction={() => void loadNotifications(false)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="space-y-4 border-b border-border pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Bell className="h-4 w-4 text-vpay-emerald" />
              Nhật ký thông báo giao dịch ({filtered.length})
            </CardTitle>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={refreshing}
              onClick={() => void loadNotifications(true)}
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
              Làm mới
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative md:col-span-8">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-vpay-muted" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo mã giao dịch, sự kiện hoặc nội dung..."
                className="pl-9"
              />
            </div>

            <div className="md:col-span-4">
              <Select value={kindFilter} onValueChange={setKindFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Loại sự kiện" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Tất cả sự kiện</SelectItem>
                  {kinds.map((k) => (
                    <SelectItem key={k} value={k}>
                      {getLiveLabel(k)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <div className="p-6">
              <StateDisplay
                variant="empty"
                compact
                title="Chưa có thông báo nào"
                description="Các cập nhật trạng thái ký quỹ, vận đơn, hậu kiểm và khiếu nại sẽ xuất hiện tại đây."
                actionLabel="Về tổng quan"
                actionHref={VPAY_ROUTES.APP_DASHBOARD}
              />
            </div>
          ) : (
            <div className="divide-y divide-border">
              {filtered.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-3 p-4 transition-colors hover:bg-surface-low/50 sm:flex-row sm:items-center sm:p-5"
                >
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-vpay-emerald/10 text-vpay-emerald">
                      <ShieldCheck className="h-4 w-4" />
                    </span>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-vpay-ink">
                          {getLiveLabel(item.kind)}
                        </span>
                        <Badge variant="outline" className="font-mono-tabular text-[10px]">
                          {formatUnixTimestampVi(item.at)}
                        </Badge>
                      </div>
                      <p className="text-xs leading-relaxed text-vpay-muted">
                        {formatActivitySummary(item)}
                      </p>
                      <div className="font-mono-tabular text-[11px] text-vpay-muted">
                        Thực hiện: {shortenAddress(item.actor)}
                      </div>
                    </div>
                  </div>

                  {item.deal && (
                    <Button
                      asChild
                      size="sm"
                      variant="outline"
                      className="shrink-0 self-start sm:self-center"
                    >
                      <Link href={VPAY_ROUTES.APP_TX_DETAIL(item.deal)}>
                        Giao dịch #{truncateMiddle(item.deal, 6, 4)}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
