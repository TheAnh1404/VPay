"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  RefreshCw,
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
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  getErrorMessage,
  isFreshAuthError,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { label as phaseLabel } from "@/components/live/model";
import type { LiveAlert } from "@/types/vpay";

export function AdminReconciliationView() {
  const session = useAccount();
  const [alerts, setAlerts] = useState<LiveAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterState, setFilterState] = useState<"ALL" | "OPEN" | "CLOSED">(
    "ALL"
  );

  // Escalate modal
  const [activeAlert, setActiveAlert] = useState<LiveAlert | null>(null);
  const [alertAction, setAlertAction] = useState<"escalate" | "close">("escalate");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [submitOk, setSubmitOk] = useState(false);

  const loadAlerts = useCallback(async () => {
    try {
      const rows = await escrowService.admin.listAlerts();
      setAlerts(rows);
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, "Không thể tải danh sách ngoại lệ."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAlerts();
    const timer = setInterval(() => void loadAlerts(), 15000);
    return () => clearInterval(timer);
  }, [loadAlerts]);

  const filtered = useMemo(() => {
    return alerts.filter((a) => {
      if (filterState === "OPEN") return a.state !== "Closed";
      if (filterState === "CLOSED") return a.state === "Closed";
      return true;
    });
  }, [alerts, filterState]);

  const openAlertAction = (item: LiveAlert, action: "escalate" | "close") => {
    setActiveAlert(item);
    setAlertAction(action);
    setReason("");
    setSubmitError(null);
    setSubmitOk(false);
    setNeedsReauth(false);
  };

  const handleEscalate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAlert) return;
    if (!reason.trim()) {
      setSubmitError(alertAction === "close" ? "Vui lòng nhập kết quả và căn cứ xử lý." : "Vui lòng nhập lý do tiếp nhận.");
      return;
    }

    setBusy(true);
    setSubmitError(null);
    setSubmitOk(false);
    setNeedsReauth(false);
    try {
      await escrowService.admin.escalateAlert({
        deal: activeAlert.deal,
        revision: activeAlert.revision,
        kind: activeAlert.kind,
        reason: reason.trim(),
        action: alertAction,
      });
      setSubmitOk(true);
      await loadAlerts();
    } catch (err) {
      if (isFreshAuthError(err)) setNeedsReauth(true);
      setSubmitError(getErrorMessage(err, "Không thể tiếp nhận ngoại lệ."));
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
        <CardHeader className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-4 w-4 text-vpay-danger" />
              Ngoại lệ & Đối soát hệ thống ({filtered.length})
            </CardTitle>
            <CardDescription>
              Theo dõi cảnh báo quá hạn, phân công lại trọng tài, lỗi lệnh hoặc đối
              soát Stellar (<code className="font-mono-tabular">/api/v1/admin/alerts</code>).
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "ALL", label: "Tất cả" },
                { key: "OPEN", label: "Đang mở / Escalated" },
                { key: "CLOSED", label: "Đã đóng" },
              ] as const
            ).map((btn) => (
              <Button
                key={btn.key}
                type="button"
                size="sm"
                variant={filterState === btn.key ? "default" : "outline"}
                onClick={() => setFilterState(btn.key)}
              >
                {btn.label}
              </Button>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadAlerts()}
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
              title="Chưa có ngoại lệ đối soát"
              description="Không có cảnh báo nào trong mục đã chọn."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Loại cảnh báo</TableHead>
                    <TableHead>Giao dịch</TableHead>
                    <TableHead>Revision</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead>Phụ trách</TableHead>
                    <TableHead>Hạn</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((a) => (
                    <TableRow key={`${a.deal}-${a.revision}-${a.kind}`}>
                      <TableCell>
                        <Badge
                          variant={
                            a.state === "Closed"
                              ? "secondary"
                              : a.state === "Escalated"
                                ? "warning"
                                : "destructive"
                          }
                        >
                          {phaseLabel(a.kind)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Link
                          href={VPAY_ROUTES.ADMIN_TX_DETAIL(a.deal)}
                          className="font-mono-tabular font-semibold text-vpay-ink hover:text-vpay-emerald hover:underline"
                        >
                          {truncateMiddle(a.deal, 6, 4)}
                        </Link>
                      </TableCell>
                      <TableCell className="font-mono-tabular text-xs">
                        Rev #{a.revision}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={a.state} />
                      </TableCell>
                      <TableCell className="font-mono-tabular text-xs text-vpay-muted">
                        {a.owner ? truncateMiddle(a.owner, 6, 4) : "Chờ tiếp nhận"}
                      </TableCell>
                      <TableCell className="font-mono-tabular text-xs text-vpay-muted">
                        {formatUnixTimestampVi(a.due)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-2">
                          {a.state !== "Closed" && (
                            <Button
                              type="button"
                              variant="accent"
                              size="sm"
                              onClick={() => openAlertAction(a, "escalate")}
                            >
                              Nhận xử lý
                            </Button>
                          )}
                          {a.canClose && a.owner === session.user.address && (
                            <Button type="button" size="sm" variant="outline" onClick={() => openAlertAction(a, "close")}>
                              Ghi kết quả và đóng
                            </Button>
                          )}
                          <Button variant="outline" size="sm" asChild>
                            <Link href={VPAY_ROUTES.ADMIN_TX_DETAIL(a.deal)}>
                              Xem deal
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(activeAlert)}
        onOpenChange={(open) => !open && setActiveAlert(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{alertAction === "close" ? "Ghi kết quả xử lý ngoại lệ" : "Tiếp nhận xử lý ngoại lệ"}</DialogTitle>
            <DialogDescription>
              {activeAlert ? `${phaseLabel(activeAlert.kind)} • Deal ${activeAlert.deal} • Rev #${activeAlert.revision}` : ""}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleEscalate} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="escalate-reason">{alertAction === "close" ? "Kết quả đối chiếu và căn cứ xử lý" : "Lý do / Phương án tiếp nhận"}</Label>
              <Textarea
                id="escalate-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ví dụ: Đã kiểm tra RPC Stellar và chuyển phân công lại..."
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
                      onClick={() =>
                        void session.connect().then(() => setNeedsReauth(false))
                      }
                    >
                      <WalletCards className="h-4 w-4" />
                      Xác thực lại ví Admin
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}

            {submitOk && (
              <Alert variant="emerald">
                <CheckCircle2 className="h-4 w-4" />
                <AlertTitle>{alertAction === "close" ? "Đã đóng ngoại lệ" : "Đã tiếp nhận ngoại lệ"}</AlertTitle>
              </Alert>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setActiveAlert(null)}
              >
                Đóng
              </Button>
              <Button type="submit" variant="accent" disabled={busy}>
                {busy ? "Đang lưu…" : alertAction === "close" ? "Xác nhận đóng" : "Xác nhận tiếp nhận"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
