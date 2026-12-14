"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  Lock,
  Package,
  ShieldCheck,
  Truck,
  Upload,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import { useOptionalAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import { CarrierBookingCard } from "@/components/features/seller/CarrierBookingCard";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  canUserUploadEvidence,
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
  isFinalEscrowPhase,
  shortenAddress,
} from "@/components/features/transactions/transaction-helpers";
import { errorMessage, isNotFoundError } from "@/lib/errors";
import {
  formatUnixTimestampVi,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { phaseLabel, TERMS } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import { stellarService } from "@/services/stellar.service";
import type { LiveOrder } from "@/types/vpay";

interface SellerShipmentViewProps {
  txId: string;
}

export function SellerShipmentView({ txId }: SellerShipmentViewProps) {
  const session = useOptionalAccount();
  const user = session?.user;
  const { pushToast } = useToast();

  const [order, setOrder] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [tracking, setTracking] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [, setTick] = useState(0);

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

  useEffect(() => {
    if (!order || isFinalEscrowPhase(order.phase) || !order.deadline) return;
    const timer = window.setInterval(() => {
      setTick((t) => (t + 1) % 1_000_000);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [order]);

  const handleDeclareShipment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    const code = tracking.trim();
    if (!code) {
      setActionError("Vui lòng nhập mã vận đơn giao đi.");
      return;
    }
    setSubmitting(true);
    setActionError("");
    setNotice("");
    try {
      const res = await escrowService.declareShipment(order.id, {
        leg: "outbound",
        tracking: code,
      });
      await loadDeal();
      const msg = `Đã khai báo vận đơn ${res.tracking}. Theo dõi trạng thái giao nhận khi hãng cập nhật.`;
      setNotice(msg);
      pushToast({ title: "Đã khai báo vận đơn", description: msg, tone: "emerald" });
      setTracking("");
    } catch (err) {
      setActionError(errorMessage(err, "Không thể khai báo vận đơn."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadEvidence = async (file: File) => {
    if (!order) return;
    setActionError("");
    setNotice("");
    if (file.size > 5 * 1024 * 1024) {
      setActionError("Tệp vượt quá giới hạn 5 MiB.");
      return;
    }
    setUploading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          resolve(String(reader.result || "").split(",")[1] || "");
        reader.onerror = () => reject(new Error("Không đọc được tệp."));
        reader.readAsDataURL(file);
      });
      await escrowService.uploadEvidence(order.id, {
        name: file.name,
        type: file.type,
        base64,
      });
      await loadDeal();
      const msg = `Đã tải lên bằng chứng đóng gói "${file.name}".`;
      setNotice(msg);
      pushToast({ title: "Đã tải bằng chứng", description: msg, tone: "emerald" });
    } catch (err) {
      setActionError(errorMessage(err, "Không thể tải lên bằng chứng."));
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
    return <StateDisplay variant="loading" />;
  }

  if (!order) {
    if (!error || isNotFoundError(error)) {
      return (
        <StateDisplay
          variant="not_found"
          title={`Không tìm thấy đơn hàng #${txId}`}
          description={
            error
              ? errorMessage(error, "Đơn hàng không tồn tại.")
              : "Đơn hàng không tồn tại."
          }
          actionLabel={`Về danh sách ${TERMS.SELLER_ORDER.toLowerCase()}`}
          actionHref={VPAY_ROUTES.APP_TRANSACTIONS("selling")}
        />
      );
    }
    return (
      <StateDisplay
        variant="error"
        title="Không thể tải thông tin vận chuyển"
        description={errorMessage(error, "Đã xảy ra lỗi khi tải trang khai báo vận đơn.")}
        onAction={() => {
          setLoading(true);
          void loadDeal();
        }}
        secondaryActionLabel={`Về danh sách ${TERMS.SELLER_ORDER.toLowerCase()}`}
        secondaryActionHref={VPAY_ROUTES.APP_TRANSACTIONS("selling")}
      />
    );
  }

  const outbound = order.shipments.find((s) => s.leg === "outbound");
  const isSeller = order.seller === walletForDeal(user, order);
  const canDeclare = isSeller && order.phase === "Funded" && !outbound;
  const canUpload = canUserUploadEvidence(order, walletForDeal(user, order));
  const countdown = order.deadline
    ? getUnixCountdownParts(order.deadline)
    : null;
  const contractId = order.contract || stellarService.getContractAddress();

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-vpay-muted">
          <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
            Tổng quan
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link
            href={VPAY_ROUTES.APP_TRANSACTIONS("selling")}
            className="hover:text-vpay-ink"
          >
            {TERMS.SELLER_ORDER}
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
            Khai báo bàn giao vận đơn
          </span>
        </div>

        <Button asChild size="sm" variant="outline" className="min-h-9">
          <Link href={VPAY_ROUTES.APP_TX_DETAIL(order.id)}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Về chi tiết giao dịch
          </Link>
        </Button>
      </div>

      {isSeller && <CarrierBookingCard deal={order.id} wallet={order.seller} allowNew={canDeclare} onBooked={loadDeal} />}
      {/* Deal Header */}
      <Card>
        <CardContent className="flex flex-col justify-between gap-4 p-6 sm:flex-row sm:items-center">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={order.phase} />
              {contractId && (
                <StellarTxBadge
                  hash={contractId}
                  label="Contract"
                  explorerUrl={stellarService.getExplorerContractUrl(contractId)}
                />
              )}
            </div>
            <h2 className="text-xl font-bold text-vpay-ink">
              {order.terms.title}
            </h2>
            <p className="text-xs text-vpay-muted">
              Người mua: {shortenAddress(order.buyer)} • Số lượng:{" "}
              {order.terms.quantity}
            </p>
          </div>
          <EscrowAmount
            amount={getDealPrincipalMinor(order)}
            asset={getDealAsset(order)}
            vndAmount={getDealVndInfo(order).vndAmount}
            vndLabelMode={getDealVndInfo(order).mode}
            size="lg"
            showNetwork
          />
        </CardContent>
      </Card>

      {notice && (
        <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
          <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
          <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
            {notice}
          </AlertDescription>
        </Alert>
      )}

      {actionError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs">{actionError}</AlertDescription>
        </Alert>
      )}

      {/* Status Banner */}
      {order.phase === "Funded" ? (
        <div className="rounded-xl bg-primary p-5 text-white shadow-elevated">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-vpay-lime text-vpay-lime-ink">
                <Lock className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-bold uppercase tracking-wider text-vpay-lime">
                  {getDealAsset(order)} đã khóa trong hợp đồng ký quỹ
                </div>
                <p className="text-sm text-white/90">
                  {outbound
                    ? `Đã khai báo mã vận đơn ${outbound.tracking}. Chờ ${outbound.provider === "relay" ? "hãng vận chuyển" : "hệ thống mô phỏng"} xác nhận tiếp nhận.`
                    : "Vui lòng đóng gói, chụp chứng cứ niêm phong (nếu cần) và khai báo mã vận đơn gửi đi đúng hạn."}
                </p>
              </div>
            </div>
            {countdown && (
              <div className="shrink-0 rounded-lg bg-white/10 px-4 py-2 text-right">
                <div className="text-[11px] text-white/70">Hạn gửi hàng</div>
                <div className="font-mono-tabular text-sm font-bold text-vpay-lime">
                  {countdown.expired ? "Đã đến hạn" : countdown.label}
                </div>
                <div className="text-[10px] text-white/70">
                  {formatUnixTimestampVi(order.deadline)}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <Alert variant="info">
          <Clock className="h-4 w-4" />
          <AlertTitle>Trạng thái hiện tại: {phaseLabel(order.phase)}</AlertTitle>
          <AlertDescription className="text-xs">
            Chỉ có thể khai báo vận đơn gửi đi mới khi giao dịch đang ở trạng
            thái <strong>Đã ký quỹ</strong> và chưa có vận đơn chiều giao đi.
          </AlertDescription>
        </Alert>
      )}

      {/* Declare Shipment Form or Existing Outbound Info */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Package className="h-4 w-4 text-vpay-emerald" />
              Khai báo mã vận đơn chiều giao đi
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            {outbound ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/5 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase text-vpay-emerald-deep">
                      Vận đơn đã khai báo
                    </span>
                    <StatusBadge status={outbound.status} />
                  </div>
                  <div className="mt-2 break-all font-mono-tabular text-lg font-bold text-vpay-ink">
                    {outbound.tracking}
                  </div>
                  <div className="mt-1 text-xs text-vpay-muted">
                    Cập nhật gần nhất: {formatUnixTimestampVi(outbound.last_at)}
                  </div>
                </div>
                <Button asChild variant="default">
                  <Link href={VPAY_ROUTES.APP_TX_TRACKING(order.id)}>
                    <Truck className="h-4 w-4" />
                    Mở trang theo dõi vận chuyển
                  </Link>
                </Button>
              </div>
            ) : canDeclare ? (
              <form onSubmit={handleDeclareShipment} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="outbound-tracking">
                    Mã vận đơn (Tracking Code){" "}
                    <span className="text-vpay-danger">*</span>
                  </Label>
                  <Input
                    id="outbound-tracking"
                    value={tracking}
                    onChange={(e) => setTracking(e.target.value)}
                    placeholder="VD: VTP-2026-991028 hoặc GHTK-HN-88291"
                    className="font-mono-tabular"
                    required
                  />
                  <p className="text-[11px] text-vpay-muted">
                    Mã vận đơn chiều giao đi sẽ được lưu vào hệ thống để đối
                    soát tự động các cập nhật từ hãng vận chuyển.
                  </p>
                </div>

                <Button type="submit" variant="accent" disabled={submitting}>
                  <Truck className="h-4 w-4" />
                  {submitting
                    ? "Đang khai báo vận đơn..."
                    : "Xác nhận khai báo vận đơn"}
                </Button>
              </form>
            ) : (
              <p className="text-xs text-vpay-muted">
                {isSeller
                  ? "Giao dịch chưa sẵn sàng để khai báo vận đơn mới."
                  : "Chỉ Người bán của giao dịch này mới được khai báo vận đơn gửi đi."}
              </p>
            )}
          </CardContent>
        </Card>

        {/* Evidence Before Shipping */}
        <Card className="lg:col-span-5">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
              Chứng cứ đóng gói ({order.evidence.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 pt-4 text-xs">
            {order.evidence.map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-low p-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-vpay-ink">
                    {ev.name}
                  </div>
                  <div className="truncate font-mono-tabular text-[10px] text-vpay-muted">
                    SHA: {ev.hash}
                  </div>
                </div>
                <Button asChild size="sm" variant="outline" className="min-h-9 min-w-9">
                  <a
                    href={escrowService.getEvidenceDownloadUrl(order.id, ev.id)}
                    aria-label={`Tải xuống ${ev.name}`}
                  >
                    <Download className="h-3.5 w-3.5" />
                  </a>
                </Button>
              </div>
            ))}

            {canUpload && (
              <label className="flex cursor-pointer flex-col gap-2 rounded-lg border border-dashed border-border p-3">
                <span className="inline-flex items-center gap-1.5 font-semibold text-vpay-ink">
                  <Upload className="h-4 w-4 text-vpay-emerald" />
                  {uploading
                    ? "Đang tải lên..."
                    : "Tải ảnh/video niêm phong (≤5 MiB)"}
                </span>
                <Input
                  type="file"
                  disabled={uploading}
                  accept="image/png,image/jpeg,application/pdf,video/webm"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void handleUploadEvidence(f);
                  }}
                />
              </label>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
