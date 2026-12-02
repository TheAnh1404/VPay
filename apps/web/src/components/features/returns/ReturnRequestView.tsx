"use client";

import React from "react";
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
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { getDealAsset } from "@/components/features/transactions/transaction-helpers";
import {
  extractDecisionSummary,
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

interface ReturnRequestViewProps {
  disputeId: string;
}

export function ReturnRequestView({ disputeId }: ReturnRequestViewProps) {
  const { user } = useAccount();
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    disputeId,
    12000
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
  const isSeller = order.seller === wallet;
  const returnShipment = order.shipments.find((s) => s.leg === "return");
  const decision = extractDecisionSummary(order);
  const countdown = getUnixCountdownParts(order.deadline);

  return (
    <div className="space-y-6">
      <DisputeSubNav order={order} currentScreenLabel="Lộ trình hoàn hàng" />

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
                    ? "Người mua cần khai báo mã vận đơn chiều hoàn (leg: return) trước thời hạn."
                    : "Vận đơn hoàn chỉ được khai báo khi Trọng tài ban hành phán quyết ReturnRequired."}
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
                    Theo dõi tái phân xử hàng hoàn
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
            <div className="rounded-lg border border-border bg-surface-low/50 p-3">
              <div className="text-vpay-muted">Khoản hoàn dự kiến cho Người mua</div>
              <div className="mt-1">
                <EscrowAmount
                  amount={decision.buyerShareStroops}
                  asset={getDealAsset(order)}
                  size="lg"
                />
              </div>
            </div>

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
