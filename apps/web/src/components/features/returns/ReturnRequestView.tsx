"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Clock,
  PackageCheck,
  RotateCcw,
  Scale,
  SendToBack,
  Truck,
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
import { DisputeSubNav } from "@/components/features/returns/DisputeSubNav";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  getDealAsset,
  getDealPrincipalMinor,
} from "@/components/features/transactions/transaction-helpers";
import {
  extractDecisionSummary,
  getDealFxParams,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import {
  formatDurationVi,
  formatUnixTimestampVi,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import { PayoutSplitSummary } from "@/components/shared/PayoutSplitSummary";
import { TERMS } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";

interface ReturnRequestViewProps {
  disputeId: string;
}

export function ReturnRequestView({ disputeId }: ReturnRequestViewProps) {
  const { pushToast } = useToast();
  const { user } = useAccount();
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    disputeId,
    12000
  );
  const [savingDelivery, setSavingDelivery] = useState(false);
  const [deliveryMessage, setDeliveryMessage] = useState("");
  const [deliveryError, setDeliveryError] = useState("");

  if (loading) return <StateDisplay variant="loading" />;

  if (error || !order) {
    return (
      <StateDisplay
        variant={
          errorStatus === 403
            ? "forbidden"
            : errorStatus === 404
              ? "not_found"
              : "error"
        }
        description={error ?? undefined}
        onAction={() => void refresh()}
      />
    );
  }

  const wallet = walletForDeal(user, order);
  const isBuyer = order.buyer === wallet;
  const isSeller = order.seller === wallet;
  const returnShipment = order.shipments.find((s) => s.leg === "return");
  const decision = extractDecisionSummary(order);
  const countdown = getUnixCountdownParts(order.deadline);
  const delivery = order.returnDelivery;
  const canEditDelivery = isSeller && order.phase === "ReturnRequired" && !returnShipment && !countdown.expired;

  async function saveDelivery(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!wallet) return;
    const fields = new FormData(event.currentTarget);
    setSavingDelivery(true);
    setDeliveryError("");
    setDeliveryMessage("");
    try {
      await escrowService.setReturnDelivery(disputeId, {
        walletAddress: wallet,
        recipient: String(fields.get("recipient") ?? ""),
        address: String(fields.get("address") ?? ""),
        phone: String(fields.get("phone") ?? ""),
      });
      await refresh();
      setDeliveryMessage("Đã chia sẻ địa chỉ hoàn hàng với bên mua.");
      pushToast({
        tone: "emerald",
        title: "Đã lưu địa chỉ nhận hàng hoàn",
      });
    } catch (cause) {
      setDeliveryError(cause instanceof Error ? cause.message : "Chưa thể lưu địa chỉ hoàn hàng.");
    } finally {
      setSavingDelivery(false);
    }
  }

  return (
    <div className="space-y-6">
      <DisputeSubNav order={order} currentScreenLabel="Lộ trình hoàn hàng" />

      {(delivery || canEditDelivery || (isBuyer && order.phase === "ReturnRequired")) && (
        <Card>
          <CardHeader><CardTitle className="text-base">Địa chỉ nhận hàng hoàn</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {delivery && (
              <p className="break-words text-sm">{delivery.recipient} · {delivery.phone}<br />{delivery.address}</p>
            )}
            {!delivery && !canEditDelivery && (
              <p className="text-sm text-vpay-muted">Người bán chưa cập nhật địa chỉ hoàn hàng trong VPay.</p>
            )}
            {canEditDelivery && (
              <form className="space-y-3" onSubmit={(event) => void saveDelivery(event)}>
                <div className="space-y-1">
                  <Label htmlFor="return-recipient">Tên người nhận</Label>
                  <Input id="return-recipient" name="recipient" defaultValue={delivery?.recipient} maxLength={100} required />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="return-address">Địa chỉ nhận</Label>
                  <Input id="return-address" name="address" defaultValue={delivery?.address} maxLength={300} required />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="return-phone">Số điện thoại nhận hàng</Label>
                  <Input id="return-phone" name="phone" type="tel" defaultValue={delivery?.phone} maxLength={30} required />
                </div>
                <Button type="submit" disabled={savingDelivery}>Lưu địa chỉ nhận hàng</Button>
              </form>
            )}
            {deliveryMessage && <p role="status" className="text-sm">{deliveryMessage}</p>}
            {deliveryError && <Alert variant="destructive"><AlertDescription>{deliveryError}</AlertDescription></Alert>}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="warning">
                <RotateCcw className="h-3.5 w-3.5" />
                Điều kiện & Lộ trình trả hàng
              </Badge>
              <StatusBadge status={order.phase} />
            </div>
            <CardTitle className="mt-2 text-lg">{order.terms.title}</CardTitle>
            <CardDescription>
              Thời hạn hoàn hàng theo điều khoản:{" "}
              <strong>{formatDurationVi(order.terms.return_window)}</strong> •
              Hậu kiểm hàng hoàn:{" "}
              <strong>{formatDurationVi(order.terms.inspection)}</strong>
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="rounded-xl border border-border bg-surface-low/60 p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Chính sách hoàn trả đã cam kết
              </div>
              <p className="mt-1.5 whitespace-pre-wrap text-sm text-vpay-ink">
                {order.terms.returnTerms || "Theo thỏa thuận hợp đồng VPay."}
              </p>
              {decision.returnFeePayer && (
                <p className="mt-2 text-sm font-medium">
                  Bên chịu phí gửi hàng hoàn theo kết luận: {decision.returnFeePayer === "buyer" ? "Người mua" : "Người bán"}.
                </p>
              )}
            </div>

            {returnShipment ? (
              <div className="rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-vpay-ink">
                    <Truck className="h-4 w-4 text-vpay-emerald" />
                    Vận đơn hoàn trả: {returnShipment.tracking}
                  </div>
                  <StatusBadge status={returnShipment.status} />
                </div>
                <p className="mt-1 text-xs text-vpay-muted">
                  Cập nhật gần nhất:{" "}
                  {returnShipment.last_at
                    ? formatUnixTimestampVi(returnShipment.last_at)
                    : "Vừa khai báo"}
                </p>
              </div>
            ) : (
              <Alert>
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Chưa có vận đơn chiều hoàn</AlertTitle>
                <AlertDescription>
                  {order.phase === "ReturnRequired"
                    ? "Người mua cần khai báo mã vận đơn chiều hoàn trước thời hạn."
                    : `Vận đơn hoàn chỉ được khai báo khi ${TERMS.ARBITRATOR} ban hành phán quyết yêu cầu hoàn trả hàng.`}
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap gap-2.5 pt-2">
              {order.phase === "ReturnRequired" && isBuyer && (
                <Button variant="accent" asChild>
                  <Link href={VPAY_ROUTES.APP_DISPUTE_RETURN_SUBMIT(order.id)}>
                    <SendToBack className="h-4 w-4" />
                    Khai báo vận đơn hoàn
                  </Link>
                </Button>
              )}

              {order.phase === "ReturnInspect" && isSeller && (
                <Button variant="accent" asChild>
                  <Link href={VPAY_ROUTES.APP_DISPUTE_RETURN_INSPECT(order.id)}>
                    <PackageCheck className="h-4 w-4" />
                    Kiểm tra & Xác nhận hàng hoàn
                  </Link>
                </Button>
              )}

              {order.phase === "ReturnDisputed" && (
                <Button variant="destructive" asChild>
                  <Link href={VPAY_ROUTES.APP_DISPUTE_SECONDARY(order.id)}>
                    <Scale className="h-4 w-4" />
                    Theo dõi {TERMS.RETURN_DISPUTED.toLowerCase()}
                  </Link>
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Right Summary */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tóm tắt hoàn trả</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <PayoutSplitSummary
              asset={getDealAsset(order)}
              totalBaseUnits={getDealPrincipalMinor(order)}
              buyerBaseUnits={decision.buyerShareStroops}
              fxRateNum={getDealFxParams(order).fxRateNum}
              fxRateDen={getDealFxParams(order).fxRateDen}
              vndTotal={getDealFxParams(order).vndTotal}
              needsReturn={decision.needsReturn}
            />

            {order.deadline > 0 && (
              <div className="rounded-lg border border-border bg-surface-low/50 p-3">
                <div className="flex items-center gap-1.5 text-vpay-muted">
                  <Clock className="h-3.5 w-3.5" />
                  Mốc thời hạn hiện tại
                </div>
                <div className="mt-1 font-mono-tabular text-sm font-bold text-vpay-ink">
                  {countdown.expired ? "Đã đến hạn" : countdown.label}
                </div>
                <div className="mt-0.5 text-vpay-muted">
                  {formatUnixTimestampVi(order.deadline)}
                </div>
              </div>
            )}

            <div className="space-y-1.5 border-t border-border pt-3">
              <div className="flex justify-between">
                <span className="text-vpay-muted">Người mua:</span>
                <span className="font-mono-tabular font-medium">
                  {order.buyer ? truncateMiddle(order.buyer, 5, 4) : "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-vpay-muted">Người bán:</span>
                <span className="font-mono-tabular font-medium">
                  {truncateMiddle(order.seller, 5, 4)}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
