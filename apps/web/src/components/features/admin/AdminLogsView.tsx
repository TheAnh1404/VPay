"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  Code2,
  Copy,
  Download,
  RefreshCw,
  ScrollText,
  Search,
  X,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { Pagination } from "@/components/shared/Pagination";
import { ResponsiveTable } from "@/components/shared/ResponsiveTable";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { errorMessage } from "@/lib/errors";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { label as activityLabel } from "@/components/live/model";
import type { LiveActivity } from "@/types/vpay";

const PAGE_SIZE = 20;

function parseBodySafe(body: string): Record<string, unknown> | null {
  if (!body) return null;
  try {
    const parsed = JSON.parse(body);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function summarizeBody(body: string): string {
  const parsed = parseBodySafe(body);
  if (!parsed) return body ? truncateMiddle(body, 28, 12) : "—";
  const entries = Object.entries(parsed).filter(
    ([, v]) => v !== null && v !== undefined && v !== ""
  );
  if (entries.length === 0) return "Không có tham số";
  return entries
    .slice(0, 3)
    .map(([k, v]) => {
      const text = typeof v === "string" ? v : JSON.stringify(v);
      return `${k}: ${text.length > 26 ? truncateMiddle(text, 12, 8) : text}`;
    })
    .join(" · ");
}

export function AdminLogsView() {
  const { pushToast } = useToast();
  const [events, setEvents] = useState<LiveActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [scopeFilter, setScopeFilter] = useState<"ALL" | "parties" | "staff">(
    "ALL"
  );
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);

  const [selectedEvent, setSelectedEvent] = useState<LiveActivity | null>(null);
  const [copied, setCopied] = useState(false);

  const loadAudit = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    try {
      const rows = await escrowService.admin.getAuditLog();
      setEvents(rows);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Không thể tải nhật ký kiểm toán."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAudit();
    const timer = setInterval(() => void loadAudit(true), 20000);
    return () => clearInterval(timer);
  }, [loadAudit]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromTs = fromDate
      ? Math.floor(Date.parse(`${fromDate}T00:00:00+07:00`) / 1000)
      : null;
    const toTs = toDate
      ? Math.floor(Date.parse(`${toDate}T23:59:59+07:00`) / 1000)
      : null;

    return events.filter((ev) => {
      if (scopeFilter !== "ALL" && ev.scope !== scopeFilter) return false;
      if (fromTs && Number.isFinite(fromTs) && ev.at < fromTs) return false;
      if (toTs && Number.isFinite(toTs) && ev.at > toTs) return false;
      if (!q) return true;
      return (
        ev.kind.toLowerCase().includes(q) ||
        activityLabel(ev.kind).toLowerCase().includes(q) ||
        (ev.deal ?? "").toLowerCase().includes(q) ||
        ev.actor.toLowerCase().includes(q) ||
        ev.body.toLowerCase().includes(q)
      );
    });
  }, [events, search, scopeFilter, fromDate, toDate]);

  useEffect(() => {
    setPage(1);
  }, [search, scopeFilter, fromDate, toDate]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pagedEvents = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  const handleExportCsv = () => {
    if (filtered.length === 0) return;
    const headers = [
      "ID",
      "Thời điểm (Unix)",
      "Thời điểm",
      "Loại sự kiện (mã)",
      "Loại sự kiện",
      "Phạm vi",
      "Giao dịch",
      "Tác nhân",
      "Payload",
    ];
    const rows = filtered.map((ev) => [
      ev.id,
      ev.at,
      formatUnixTimestampVi(ev.at),
      ev.kind,
      activityLabel(ev.kind),
      ev.scope,
      ev.deal ?? "",
      ev.actor || "system",
      ev.body,
    ]);
    const csv = [headers, ...rows]
      .map((row) =>
        row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")
      )
      .join("\r\n");

    const url = URL.createObjectURL(
      new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" })
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `vpay-audit-logs-${fromDate || "all"}-${toDate || "now"}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    pushToast({
      tone: "emerald",
      title: "Đã xuất nhật ký kiểm toán",
      description: `Đã tải xuống ${filtered.length} sự kiện dưới dạng CSV.`,
    });
  };

  const handleCopyPayload = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  };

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

  const parsedSelected = selectedEvent
    ? parseBodySafe(selectedEvent.body)
    : null;
  const formattedPayload = selectedEvent
    ? parsedSelected
      ? JSON.stringify(parsedSelected, null, 2)
      : selectedEvent.body || "{}"
    : "";

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ScrollText className="h-4 w-4 text-vpay-emerald" />
                Nhật ký kiểm toán toàn hệ thống ({filtered.length})
              </CardTitle>
              <CardDescription>
                Tối đa 500 sự kiện hệ thống gần nhất (bao gồm phạm vi các bên
                giao dịch và nhân sự vận hành).
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={filtered.length === 0}
                onClick={handleExportCsv}
                className="min-h-9"
              >
                <Download className="h-4 w-4" />
                Xuất CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Làm mới nhật ký kiểm toán"
                disabled={refreshing}
                onClick={() => void loadAudit(true)}
                className="min-h-9 min-w-9"
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                />
              </Button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="audit-search">Tìm kiếm</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
                <Input
                  id="audit-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Loại, giao dịch, ví, nội dung..."
                  className="pl-9"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="audit-scope">Phạm vi</Label>
              <Select
                value={scopeFilter}
                onValueChange={(v) =>
                  setScopeFilter(v as "ALL" | "parties" | "staff")
                }
              >
                <SelectTrigger id="audit-scope">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Tất cả phạm vi</SelectItem>
                  <SelectItem value="parties">Các bên (parties)</SelectItem>
                  <SelectItem value="staff">Nhân sự (staff)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="audit-from">Từ ngày</Label>
              <Input
                id="audit-from"
                type="date"
                value={fromDate}
                max={toDate || undefined}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="audit-to">Đến ngày</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="audit-to"
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={(e) => setToDate(e.target.value)}
                />
                {(fromDate || toDate) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Xóa bộ lọc ngày"
                    onClick={() => {
                      setFromDate("");
                      setToDate("");
                    }}
                    className="h-10 w-10 shrink-0"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <ResponsiveTable<LiveActivity>
            rows={pagedEvents}
            getKey={(ev) => String(ev.id)}
            empty={
              <StateDisplay
                variant="empty"
                compact
                title="Chưa có nhật ký phù hợp"
                description="Không có sự kiện nào khớp với từ khóa hoặc bộ lọc."
              />
            }
            columns={[
              {
                key: "at",
                header: "Thời điểm",
                cell: (ev) => (
                  <span className="whitespace-nowrap font-mono-tabular text-xs text-vpay-muted">
                    {formatUnixTimestampVi(ev.at)}
                  </span>
                ),
              },
              {
                key: "kind",
                header: "Loại sự kiện",
                cell: (ev) => (
                  <Badge
                    variant={ev.kind === "Denied" ? "destructive" : "secondary"}
                  >
                    {activityLabel(ev.kind)}
                  </Badge>
                ),
              },
              {
                key: "scope",
                header: "Phạm vi",
                cell: (ev) => (
                  <Badge variant="outline">
                    {ev.scope === "staff" ? "Nhân sự" : "Các bên"}
                  </Badge>
                ),
              },
              {
                key: "deal",
                header: "Giao dịch",
                cell: (ev) =>
                  ev.deal ? (
                    <Link
                      href={VPAY_ROUTES.ADMIN_TX_DETAIL(ev.deal)}
                      className="font-mono-tabular text-xs font-semibold text-vpay-emerald hover:underline"
                    >
                      {truncateMiddle(ev.deal, 6, 4)}
                    </Link>
                  ) : (
                    <span className="text-xs text-vpay-muted">—</span>
                  ),
              },
              {
                key: "actor",
                header: "Tác nhân",
                cell: (ev) => (
                  <span
                    className="font-mono-tabular text-xs text-vpay-muted"
                    title={ev.actor || "system"}
                  >
                    {ev.actor ? truncateMiddle(ev.actor, 6, 4) : "Hệ thống"}
                  </span>
                ),
              },
              {
                key: "payload",
                header: "Tóm tắt",
                cell: (ev) => (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="max-w-xs truncate font-mono-tabular text-xs text-vpay-muted">
                      {summarizeBody(ev.body)}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedEvent(ev);
                        setCopied(false);
                      }}
                      className="min-h-9 shrink-0"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      Chi tiết
                    </Button>
                  </div>
                ),
              },
            ]}
          />

          <Pagination
            page={safePage}
            pageCount={pageCount}
            onPageChange={setPage}
          />
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(selectedEvent)}
        onOpenChange={(open) => {
          if (!open) setSelectedEvent(null);
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              Chi tiết sự kiện{" "}
              {selectedEvent ? activityLabel(selectedEvent.kind) : ""}
            </DialogTitle>
            <DialogDescription className="font-mono-tabular">
              {selectedEvent
                ? `#${selectedEvent.id} • ${formatUnixTimestampVi(selectedEvent.at)} • ${selectedEvent.scope}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          {selectedEvent && (
            <div className="space-y-4 text-xs">
              <div className="grid gap-2 rounded-xl border border-border bg-surface-low/50 p-3.5 sm:grid-cols-2">
                <div>
                  <span className="text-vpay-muted">Mã sự kiện: </span>
                  <span className="font-mono-tabular font-semibold text-vpay-ink">
                    {selectedEvent.kind}
                  </span>
                </div>
                <div>
                  <span className="text-vpay-muted">Tác nhân: </span>
                  <span className="break-all font-mono-tabular font-semibold text-vpay-ink">
                    {selectedEvent.actor || "system"}
                  </span>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-vpay-muted">Giao dịch: </span>
                  {selectedEvent.deal ? (
                    <Link
                      href={VPAY_ROUTES.ADMIN_TX_DETAIL(selectedEvent.deal)}
                      className="font-mono-tabular font-semibold text-vpay-emerald hover:underline"
                    >
                      {selectedEvent.deal}
                    </Link>
                  ) : (
                    <span className="text-vpay-ink">—</span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-vpay-ink">
                    Dữ liệu Payload JSON
                  </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleCopyPayload(formattedPayload)}
                      className="min-h-9"
                    >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-vpay-emerald" />
                        Đã chép
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Sao chép JSON
                      </>
                    )}
                  </Button>
                </div>
                <pre className="max-h-72 overflow-auto rounded-xl border border-border bg-surface-low p-3 font-mono-tabular text-[11px] leading-relaxed text-vpay-ink">
                  {formattedPayload}
                </pre>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSelectedEvent(null)}
              className="min-h-10"
            >
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
