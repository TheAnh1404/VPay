"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FolderLock,
  RotateCcw,
  SendToBack,
  Truck,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import { DisputeSubNav } from "@/components/features/returns/DisputeSubNav";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  getErrorMessage,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, getUnixCountdownParts } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS, phaseLabel } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";

interface ReturnSubmitViewProps {
  disputeId: string;
}

export function ReturnSubmitView({ disputeId }: ReturnSubmitViewProps) {
  const { pushToast } = useToast();
  const { user } = useAccount();
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    disputeId,
    12000
  );

  const [tracking, setTracking] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedTracking, setSubmittedTracking] = useState<string | null>(
    null
  );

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
  const returnShipment = order.shipments.find((s) => s.leg === "return");
  const canSubmit =
    isBuyer && order.phase === "ReturnRequired" && !returnShipment;
  const countdown = getUnixCountdownParts(order.deadline);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const trimmed = tracking.trim();
    if (trimmed.length < 3) {
      setSubmitError("Vui lòng nhập mã vận đơn hoàn hợp lệ (tối thiểu 3 ký tự).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await escrowService.declareShipment(order.id, {
        leg: "return",
        tracking: trimmed,
      });
      setSubmittedTracking(res.tracking);
      setTracking("");
      pushToast({
        tone: "emerald",
        title: "Đã khai báo vận đơn hoàn trả",
        description: `Mã vận đơn ${res.tracking} đã được ghi nhận vào hồ sơ.`,
      });
      await refresh();
    } catch (err) {
      setSubmitError(
        getErrorMessage(err, "Không thể khai báo vận đơn hoàn trả.")
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <DisputeSubNav order={order} currentScreenLabel="Gửi vận đơn hoàn" />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <SendToBack className="h-4 w-4 text-vpay-emerald" />
            Khai báo vận đơn hoàn trả
          </CardTitle>
          <CardDescription>
            Hạn gửi hàng hoàn: {formatUnixTimestampVi(order.deadline)} (
            {countdown.expired ? "Đã đến hạn" : `Còn ${countdown.label}`})
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {order.returnDelivery && (
            <div className="rounded-lg border border-border bg-surface-low/50 p-3.5 text-sm">
              <p className="font-semibold text-vpay-ink">Địa chỉ nhận hàng hoàn</p>
              <p className="mt-1 text-vpay-ink">
                {order.returnDelivery.recipient} · {order.returnDelivery.phone}
              </p>
              <p className="break-words text-vpay-muted">
                {order.returnDelivery.address}
              </p>
            </div>
          )}

          {submittedTracking && (
            <Alert variant="emerald">
              <CheckCircle2 className="h-4 w-4" />
              <AlertTitle>
                Khai báo vận đơn hoàn thành công: {submittedTracking}
              </AlertTitle>
              <AlertDescription className="mt-2 space-y-3 text-xs">
                <p>
                  Vận đơn hoàn đã được ghi nhận. Khi đơn vị vận chuyển giao hàng tới Người
                  bán, Người bán sẽ kiểm tra hàng hoàn để hoàn tất hoàn tiền cho bạn.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="accent" size="sm" className="min-h-9" asChild>
                    <Link href={VPAY_ROUTES.APP_DISPUTE_RETURN(order.id)}>
                      <RotateCcw className="h-3.5 w-3.5" />
                      Theo dõi lộ trình hoàn hàng
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </Button>
                  <Button variant="outline" size="sm" className="min-h-9" asChild>
                    <Link href={VPAY_ROUTES.APP_DISPUTE_EVIDENCE(order.id)}>
                      <FolderLock className="h-3.5 w-3.5" />
                      Bổ sung ảnh đóng gói
                    </Link>
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}

          {returnShipment ? (
            <Alert variant="emerald">
              <Truck className="h-4 w-4" />
              <AlertTitle>
                Đã khai báo vận đơn hoàn: {returnShipment.tracking}
              </AlertTitle>
              <AlertDescription className="mt-2 space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span>
                    {returnShipment.provider === "relay"
                      ? "Trạng thái hãng vận chuyển:"
                      : "Trạng thái giao nhận:"}
                  </span>
                  <StatusBadge status={returnShipment.status} />
                </div>
                <p className="text-xs">
                  Thời hạn kiểm tra hàng hoàn của Người bán bắt đầu sau khi kiện hàng
                  được xác nhận đã giao tới nơi.
                </p>
                {!submittedTracking && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="accent" size="sm" className="min-h-9" asChild>
                      <Link href={VPAY_ROUTES.APP_DISPUTE_RETURN(order.id)}>
                        <RotateCcw className="h-3.5 w-3.5" />
                        Theo dõi lộ trình hoàn hàng
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                    <Button variant="outline" size="sm" className="min-h-9" asChild>
                      <Link href={VPAY_ROUTES.APP_DISPUTE_DETAIL(order.id)}>
                        Về hồ sơ chi tiết
                      </Link>
                    </Button>
                  </div>
                )}
              </AlertDescription>
            </Alert>
          ) : !canSubmit ? (
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Chưa thể khai báo vận đơn hoàn</AlertTitle>
              <AlertDescription className="mt-1 space-y-2 text-xs">
                <p>
                  Chỉ Người mua được khai báo vận đơn chiều hoàn khi hồ sơ đang ở giai
                  đoạn <strong>{phaseLabel("ReturnRequired")}</strong> (hiện tại:{" "}
                  <strong>{phaseLabel(order.phase)}</strong>).
                </p>
                {order.phase === "ReturnRequired" && countdown.expired && (
                  <Button variant="destructive" size="sm" className="min-h-9" asChild>
                    <Link href={VPAY_ROUTES.APP_DISPUTE_NEW(order.id)}>
                      Quá hạn trả hàng — Mở {TERMS.RETURN_DISPUTED}
                    </Link>
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="return-tracking">Mã vận đơn hoàn trả</Label>
                <Input
                  id="return-tracking"
                  value={tracking}
                  onChange={(e) => setTracking(e.target.value)}
                  placeholder="Ví dụ: VPAY-RET-20261128"
                  required
                />
              </div>

              {submitError && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>Khai báo thất bại</AlertTitle>
                  <AlertDescription>{submitError}</AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 text-xs text-vpay-muted">
                  <Clock className="h-3.5 w-3.5" />
                  Đính kèm ảnh đóng gói kiện hoàn tại mục Bằng chứng để tự bảo vệ.
                </div>
                <Button type="submit" variant="accent" disabled={submitting}>
                  {submitting ? "Đang khai báo..." : "Xác nhận gửi vận đơn hoàn"}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
