"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Clock,
  RefreshCw,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { useOptionalAccount } from "@/components/live/session";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  formatActivitySummary,
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
  getLiveLabel,
  shortenAddress,
} from "@/components/features/transactions/transaction-helpers";
import { errorMessage, isNotFoundError } from "@/lib/errors";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { walletForDeal } from "@/lib/wallet";
import { escrowService } from "@/services/escrow.service";
import type { LiveOrder } from "@/types/vpay";

interface TransactionTrackingViewProps {
  txId: string;
}

const LOGISTICS_EVENT_KINDS = new Set([
  "LabelDeclared",
  "CarrierEvent",
  "shipped",
  "delivered",
  "incident",
]);

export function TransactionTrackingView({
  txId,
}: TransactionTrackingViewProps) {
  const user = useOptionalAccount()?.user;
  const { pushToast } = useToast();
  const [order, setOrder] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState("");
  const [syncError, setSyncError] = useState("");

  const loadDeal = useCallback(async () => {
    setError(null);
    try {
      const data = await escrowService.getDeal(txId);
      setOrder(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [txId]);

  useEffect(() => {
    setLoading(true);
    void loadDeal();
  }, [loadDeal]);

  const handleSync = async () => {
    if (!order) return;
    setSyncing(true);
    setSyncNotice("");
    setSyncError("");
    try {
      const reconciled = await escrowService.reconcileDeal(
        order.id,
        walletForDeal(user, order)
      );
      setOrder(reconciled);
      const msg = "Đã đồng bộ trạng thái vận chuyển và ký quỹ mới nhất.";
      setSyncNotice(msg);
      pushToast({
        title: "Đồng bộ thành công",
        description: msg,
        tone: "emerald",
      });
    } catch (err) {
      const msg = errorMessage(err, "Không thể đồng bộ trạng thái giao nhận.");
      setSyncError(msg);
      pushToast({
        title: "Đồng bộ thất bại",
        description: msg,
        tone: "destructive",
      });
    } finally {
      setSyncing(false);
    }
  };

  const logisticsEvents = useMemo(() => {
    if (!order) return [];
    return order.history.filter((h) => LOGISTICS_EVENT_KINDS.has(h.kind));
  }, [order]);

  if (loading) {
    return <StateDisplay variant="loading" />;
  }

  if (!order) {
    if (!error || isNotFoundError(error)) {
      return (
        <StateDisplay
          variant="not_found"
          title={`Không tìm thấy giao dịch #${txId}`}
          description={
            error
              ? errorMessage(error, "Giao dịch không tồn tại.")
              : "Giao dịch không tồn tại."
          }
          actionLabel="Về danh sách giao dịch"
          actionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
        />
      );
    }
    return (
      <StateDisplay
        variant="error"
        title="Không thể tải hành trình giao nhận"
        description={errorMessage(error, "Đã xảy ra lỗi khi tải thông tin vận đơn.")}
        onAction={() => {
          setLoading(true);
          void loadDeal();
        }}
        secondaryActionLabel="Về danh sách giao dịch"
        secondaryActionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-vpay-muted">
          <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
            Tổng quan
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link
            href={VPAY_ROUTES.APP_TX_DETAIL(order.id)}
            className="font-mono-tabular hover:text-vpay-ink"
          >
            #{truncateMiddle(order.id, 7, 5)}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-semibold text-vpay-ink">
            Theo dõi vận chuyển
          </span>
        </div>

        <Button asChild size="sm" variant="outline" className="min-h-9">
          <Link href={VPAY_ROUTES.APP_TX_DETAIL(order.id)}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Quay lại chi tiết đơn
          </Link>
        </Button>
      </div>

      {/* Header */}
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={order.phase} />
            <Badge variant="outline" className="font-mono-tabular">
              {order.shipments.length} vận đơn
            </Badge>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-vpay-ink sm:text-2xl">
            {order.terms.title}
          </h2>
          <div className="flex flex-wrap items-center gap-3 text-xs text-vpay-muted">
            <EscrowAmount
              amount={getDealPrincipalMinor(order)}
              asset={getDealAsset(order)}
              vndAmount={getDealVndInfo(order).vndAmount}
              vndLabelMode={getDealVndInfo(order).mode}
              size="sm"
            />
            <span>• Cập nhật lúc {formatUnixTimestampVi(order.checked || order.created)}</span>
          </div>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-9"
          disabled={syncing}
          onClick={() => void handleSync()}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Đang đồng bộ..." : "Đồng bộ trạng thái"}
        </Button>
      </div>

      {syncNotice && (
        <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
          <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
          <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
            {syncNotice}
          </AlertDescription>
        </Alert>
      )}

      {syncError && (
        <Alert variant="destructive">
          <AlertTitle className="text-xs font-semibold">Không thể đồng bộ trạng thái</AlertTitle>
          <AlertDescription className="text-xs">{syncError}</AlertDescription>
        </Alert>
      )}

      {/* Architectural Notice */}
      <Alert variant="info">
        <ShieldCheck className="h-4 w-4" />
        <AlertTitle>
          Tách bạch dữ liệu vận chuyển &amp; {TERMS.RELEASE.toLowerCase()} ký quỹ
        </AlertTitle>
        <AlertDescription className="text-xs leading-relaxed">
          Mốc <strong>Đã giao hàng</strong> từ hãng vận chuyển chỉ kích hoạt cửa sổ{" "}
          {TERMS.INSPECTION.toLowerCase()}, không tự động giải ngân ngay lập tức. Tài sản{" "}
          {getDealAsset(order)} được giữ an toàn cho đến khi người mua xác nhận hoặc hết hạn{" "}
          {TERMS.INSPECTION.toLowerCase()} không có {TERMS.DISPUTE.toLowerCase()}.
        </AlertDescription>
      </Alert>

      {/* Shipments List */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-6">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Truck className="h-4 w-4 text-vpay-emerald" />
              Danh sách vận đơn ({order.shipments.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            {order.shipments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-surface-low/50 p-5 text-center text-xs text-vpay-muted">
                Chưa có vận đơn nào được khai báo cho giao dịch này.
              </div>
            ) : (
              order.shipments.map((s) => (
                <div
                  key={`${s.leg}-${s.tracking}`}
                  className="rounded-xl border border-border bg-surface-low p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="secondary">
                      {s.leg === "return"
                        ? "Chiều hoàn hàng"
                        : "Chiều giao đi"}
                    </Badge>
                    <StatusBadge status={s.status} />
                  </div>
                  <div className="break-all font-mono-tabular text-base font-bold text-vpay-ink">
                    {s.tracking}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-vpay-muted">
                    <Clock className="h-3.5 w-3.5" />
                    <span>
                      Cập nhật gần nhất:{" "}
                      {s.last_at ? formatUnixTimestampVi(s.last_at) : "Chưa có sự kiện"}
                    </span>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Carrier / Logistics Event History */}
        <Card className="lg:col-span-6">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="text-base">
              Nhật ký sự kiện giao nhận ({logisticsEvents.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 pt-5">
            {logisticsEvents.length === 0 ? (
              <p className="text-xs text-vpay-muted">
                Chưa phát sinh sự kiện cập nhật nào từ đơn vị vận chuyển.
              </p>
            ) : (
              logisticsEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start gap-3 border-b border-border/60 pb-3 text-xs last:border-b-0 last:pb-0"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-vpay-ink">
                        {getLiveLabel(ev.kind)}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-vpay-muted">
                        {formatUnixTimestampVi(ev.at)}
                      </span>
                    </div>
                    <p className="text-vpay-muted">
                      {formatActivitySummary(ev)}
                    </p>
                    <div className="font-mono-tabular text-[11px] text-vpay-muted">
                      Nguồn: {shortenAddress(ev.actor)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
