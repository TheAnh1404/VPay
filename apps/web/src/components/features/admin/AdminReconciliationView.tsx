"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  RefreshCw,
  Search,
  ShieldAlert,
  WalletCards,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { Pagination } from "@/components/shared/Pagination";
import { ResponsiveTable } from "@/components/shared/ResponsiveTable";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { errorMessage, isFreshAuthError } from "@/lib/errors";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { label as alertLabel } from "@/components/live/model";
import type { LiveAlert } from "@/types/vpay";

const PAGE_SIZE = 10;

export function AdminReconciliationView() {
  const session = useAccount();
  const { pushToast } = useToast();
  const [alerts, setAlerts] = useState<LiveAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterState, setFilterState] = useState<"ALL" | "OPEN" | "CLOSED">(
    "ALL"
  );
  const [kindFilter, setKindFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [sortOrder, setSortOrder] = useState<"overdue" | "default">("overdue");
  const [page, setPage] = useState(1);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  // Escalate / Close modal
  const [activeAlert, setActiveAlert] = useState<LiveAlert | null>(null);
  const [alertAction, setAlertAction] = useState<"escalate" | "close">(
    "escalate"
  );
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);

  const loadAlerts = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    try {
      const rows = await escrowService.admin.listAlerts();
      setAlerts(rows);
      setNowSec(Math.floor(Date.now() / 1000));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Không thể tải danh sách ngoại lệ."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAlerts();
    const timer = setInterval(() => void loadAlerts(true), 15000);
    return () => clearInterval(timer);
  }, [loadAlerts]);

  const uniqueKinds = useMemo(
    () => Array.from(new Set(alerts.map((a) => a.kind))),
    [alerts]
  );

  const counts = useMemo(
    () => ({
      ALL: alerts.length,
      OPEN: alerts.filter((a) => a.state !== "Closed").length,
      CLOSED: alerts.filter((a) => a.state === "Closed").length,
    }),
    [alerts]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = alerts.filter((a) => {
      if (filterState === "OPEN" && a.state === "Closed") return false;
      if (filterState === "CLOSED" && a.state !== "Closed") return false;
      if (kindFilter !== "ALL" && a.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        a.deal.toLowerCase().includes(q) ||
        a.kind.toLowerCase().includes(q) ||
        alertLabel(a.kind).toLowerCase().includes(q) ||
        (a.owner ?? "").toLowerCase().includes(q)
      );
    });

    if (sortOrder === "default") return list;

    return [...list].sort((a, b) => {
      const aClosed = a.state === "Closed" ? 1 : 0;
      const bClosed = b.state === "Closed" ? 1 : 0;
      if (aClosed !== bClosed) return aClosed - bClosed;
      const aOverdue = a.state !== "Closed" && a.due > 0 && a.due < nowSec ? 0 : 1;
      const bOverdue = b.state !== "Closed" && b.due > 0 && b.due < nowSec ? 0 : 1;
      if (aOverdue !== bOverdue) return aOverdue - bOverdue;
      return (a.due || 0) - (b.due || 0);
    });
  }, [alerts, filterState, kindFilter, search, sortOrder, nowSec]);

  useEffect(() => {
    setPage(1);
  }, [filterState, kindFilter, search, sortOrder]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pagedAlerts = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  const openAlertAction = (item: LiveAlert, action: "escalate" | "close") => {
    setActiveAlert(item);
    setAlertAction(action);
    setReason("");
    setSubmitError(null);
    setNeedsReauth(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAlert || busy) return;
    if (!reason.trim()) {
      setSubmitError(
        alertAction === "close"
          ? "Vui lòng nhập kết quả và căn cứ xử lý."
          : "Vui lòng nhập lý do tiếp nhận."
      );
      return;
    }

    setBusy(true);
    setSubmitError(null);
    setNeedsReauth(false);
    try {
      await escrowService.admin.escalateAlert({
        deal: activeAlert.deal,
        revision: activeAlert.revision,
        kind: activeAlert.kind,
        reason: reason.trim(),
        action: alertAction,
      });
      const dealShort = truncateMiddle(activeAlert.deal, 6, 4);
      setActiveAlert(null);
      setReason("");
      pushToast({
        tone: "emerald",
        title:
          alertAction === "close"
            ? "Đã ghi kết quả và đóng ngoại lệ"
            : "Đã tiếp nhận xử lý ngoại lệ",
        description: `${alertLabel(activeAlert.kind)} • Giao dịch ${dealShort}`,
      });
      await loadAlerts(true);
    } catch (err) {
      if (isFreshAuthError(err)) setNeedsReauth(true);
      setSubmitError(errorMessage(err, "Không thể cập nhật ngoại lệ."));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <StateDisplay variant="loading" />;

  if (error) {
    return (
      <StateDisplay
        variant="error"
        description={error}
        onAction={() => void loadAlerts()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldAlert className="h-4 w-4 text-vpay-danger" />
                Ngoại lệ &amp; Đối soát hệ thống ({filtered.length})
              </CardTitle>
              <CardDescription>
                Theo dõi cảnh báo quá hạn, phân công lại trọng tài, lỗi lệnh
                hoặc yêu cầu đối soát Stellar.
              </CardDescription>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Làm mới danh sách ngoại lệ"
              disabled={refreshing}
              onClick={() => void loadAlerts(true)}
              className="min-h-9 self-start sm:self-auto"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
              Làm mới
            </Button>
          </div>

          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <SegmentedTabs
              value={filterState}
              onValueChange={setFilterState}
              ariaLabel="Lọc theo trạng thái ngoại lệ"
              size="sm"
              items={[
                { value: "ALL", label: "Tất cả", count: counts.ALL },
                { value: "OPEN", label: "Đang mở / Đang xử lý", count: counts.OPEN },
                { value: "CLOSED", label: "Đã đóng", count: counts.CLOSED },
              ]}
            />

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
                <Input
                  aria-label="Tìm theo mã giao dịch, loại cảnh báo hoặc phụ trách"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm mã deal, phụ trách..."
                  className="pl-9"
                />
              </div>

              <Select value={kindFilter} onValueChange={setKindFilter}>
                <SelectTrigger
                  className="w-full sm:w-48"
                  aria-label="Lọc theo loại cảnh báo"
                >
                  <SelectValue placeholder="Tất cả loại" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Tất cả loại cảnh báo</SelectItem>
                  {uniqueKinds.map((k) => (
                    <SelectItem key={k} value={k}>
                      {alertLabel(k)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={sortOrder}
                onValueChange={(v) => setSortOrder(v as "overdue" | "default")}
              >
                <SelectTrigger
                  className="w-full sm:w-44"
                  aria-label="Sắp xếp cảnh báo"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="overdue">Quá hạn ưu tiên</SelectItem>
                  <SelectItem value="default">Thứ tự mặc định</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <ResponsiveTable<LiveAlert>
            rows={pagedAlerts}
            getKey={(a) => `${a.deal}-${a.revision}-${a.kind}`}
            empty={
              <StateDisplay
                variant="empty"
                compact
                title="Chưa có ngoại lệ đối soát"
                description="Không có cảnh báo nào trong mục đã chọn."
              />
            }
            columns={[
              {
                key: "kind",
                header: "Loại cảnh báo",
                cell: (a) => (
                  <Badge
                    variant={
                      a.state === "Closed"
                        ? "secondary"
                        : a.state === "Escalated"
                          ? "warning"
                          : "destructive"
                    }
                  >
                    {alertLabel(a.kind)}
                  </Badge>
                ),
              },
              {
                key: "deal",
                header: "Giao dịch",
                cell: (a) => (
                  <Link
                    href={VPAY_ROUTES.ADMIN_TX_DETAIL(a.deal)}
                    className="font-mono-tabular font-semibold text-vpay-ink hover:text-vpay-emerald hover:underline"
                  >
                    {truncateMiddle(a.deal, 6, 4)}
                  </Link>
                ),
              },
              {
                key: "revision",
                header: "Revision",
                cell: (a) => (
                  <span className="font-mono-tabular text-xs">
                    Rev #{a.revision}
                  </span>
                ),
              },
              {
                key: "state",
                header: "Trạng thái",
                cell: (a) => (
                  <Badge
                    variant={
                      a.state === "Closed"
                        ? "secondary"
                        : a.state === "Escalated"
                          ? "warning"
                          : "destructive"
                    }
                  >
                    {a.state === "Closed"
                      ? "Đã đóng"
                      : a.state === "Escalated"
                        ? "Đang xử lý"
                        : "Đang mở"}
                  </Badge>
                ),
              },
              {
                key: "owner",
                header: "Phụ trách",
                cell: (a) => {
                  const isMine =
                    Boolean(session.user.address) &&
                    a.owner === session.user.address;
                  return (
                    <span className="font-mono-tabular text-xs text-vpay-muted">
                      {a.owner
                        ? `${truncateMiddle(a.owner, 6, 4)}${isMine ? " (Bạn)" : ""}`
                        : "Chờ tiếp nhận"}
                    </span>
                  );
                },
              },
              {
                key: "due",
                header: "Hạn xử lý",
                cell: (a) => {
                  const isOverdue =
                    a.state !== "Closed" && a.due > 0 && a.due < nowSec;
                  return (
                    <div className="space-y-0.5">
                      <span className="font-mono-tabular text-xs text-vpay-muted">
                        {formatUnixTimestampVi(a.due)}
                      </span>
                      {isOverdue && (
                        <div>
                          <Badge variant="destructive" className="text-[11px]">
                            <Clock className="mr-1 h-3 w-3" />
                            Quá hạn
                          </Badge>
                        </div>
                      )}
                    </div>
                  );
                },
              },
              {
                key: "actions",
                header: "Thao tác & Quy tắc",
                className: "text-right",
                cell: (a) => {
                  const isMine =
                    Boolean(session.user.address) &&
                    a.owner === session.user.address;
                  const canTakeOver =
                    a.state === "Open" ||
                    (a.state === "Escalated" && !isMine);
                  const canCloseNow =
                    a.state === "Escalated" && Boolean(a.canClose) && isMine;

                  let explanation: string | null = null;
                  if (a.state === "Open") {
                    explanation = "Cần nhận xử lý trước khi đóng.";
                  } else if (a.state === "Escalated") {
                    if (isMine && !a.canClose) {
                      explanation =
                        "Tự động đóng sau khi đối soát Stellar hoặc xử lý trên giao dịch.";
                    } else if (!isMine) {
                      explanation =
                        "Đang do quản trị viên khác phụ trách; nhận lại để xử lý.";
                    }
                  }

                  return (
                    <div className="flex flex-col items-end gap-1.5">
                      <div className="inline-flex flex-wrap items-center justify-end gap-2">
                        {canTakeOver && (
                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            onClick={() => openAlertAction(a, "escalate")}
                            className="min-h-9"
                          >
                            {a.state === "Escalated"
                              ? "Tiếp nhận thay"
                              : "Nhận xử lý"}
                          </Button>
                        )}
                        {canCloseNow && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openAlertAction(a, "close")}
                            className="min-h-9"
                          >
                            Ghi kết quả và đóng
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          asChild
                          className="min-h-9"
                        >
                          <Link href={VPAY_ROUTES.ADMIN_TX_DETAIL(a.deal)}>
                            Xem deal
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </div>
                      {explanation && (
                        <span className="max-w-[240px] text-right text-[11px] text-vpay-muted">
                          {explanation}
                        </span>
                      )}
                    </div>
                  );
                },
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
        open={Boolean(activeAlert)}
        onOpenChange={(open) => {
          if (!open && !busy) setActiveAlert(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {alertAction === "close"
                ? "Ghi kết quả xử lý ngoại lệ"
                : "Tiếp nhận xử lý ngoại lệ"}
            </DialogTitle>
            <DialogDescription className="break-all">
              {activeAlert
                ? `${alertLabel(activeAlert.kind)} • Giao dịch ${activeAlert.deal} • Rev #${activeAlert.revision}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="escalate-reason">
                {alertAction === "close"
                  ? "Kết quả đối chiếu và căn cứ xử lý"
                  : "Lý do / Phương án tiếp nhận"}
              </Label>
              <Textarea
                id="escalate-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ví dụ: Đã kiểm tra trạng thái Stellar và chuyển phân công lại..."
                required
              />
            </div>

            {submitError && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Chưa cập nhật được ngoại lệ</AlertTitle>
                <AlertDescription className="space-y-2">
                  <p>{submitError}</p>
                  {needsReauth && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-9"
                      onClick={() =>
                        void session
                          .connect()
                          .then(() => {
                            setNeedsReauth(false);
                            setSubmitError(null);
                          })
                          .catch((err: unknown) =>
                            setSubmitError(
                              errorMessage(
                                err,
                                "Không thể xác thực lại ví Admin."
                              )
                            )
                          )
                      }
                    >
                      <WalletCards className="h-4 w-4" />
                      Xác thực lại ví Admin
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setActiveAlert(null)}
                className="min-h-10"
              >
                Đóng
              </Button>
              <Button
                type="submit"
                variant="accent"
                disabled={busy}
                className="min-h-10"
              >
                {busy
                  ? "Đang lưu…"
                  : alertAction === "close"
                    ? "Xác nhận đóng"
                    : "Xác nhận tiếp nhận"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
