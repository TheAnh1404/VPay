"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  Gavel,
  PackageCheck,
  RotateCcw,
  Scale,
  SendToBack,
  ShieldCheck,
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
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import {
  extractDecisionSummary,
  isTerminalPhase,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";

interface DisputeDecisionViewProps {
  disputeId: string;
}

export function DisputeDecisionView({ disputeId }: DisputeDecisionViewProps) {
  const { user } = useAccount();
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    disputeId,
    12000
  );

  const decision = useMemo(
    () => (order ? extractDecisionSummary(order) : null),
    [order]
  );

  if (loading) return <StateDisplay variant="loading" />;

  if (error || !order || !decision) {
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

  return (
    <div className="space-y-6">
      <DisputeSubNav order={order} currentScreenLabel="Phán quyết Trọng tài" />

      {!decision.hasDecision ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="h-4 w-4 text-amber-600" />
              Hồ sơ chưa có phán quyết chính thức
            </CardTitle>
            <CardDescription>
              Trạng thái hiện tại: <StatusBadge status={order.phase} />.{" "}
              {order.assigned
                ? `Trọng tài viên phụ trách: ${truncateMiddle(order.assigned, 6, 4)}.`
                : "Đang chờ Quản trị viên phân công Trọng tài viên."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {decision.draftNote && (
              <Alert>
                <Gavel className="h-4 w-4" />
                <AlertTitle>Dự thảo ghi nhận gần nhất</AlertTitle>
                <AlertDescription>{decision.draftNote}</AlertDescription>
              </Alert>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link href={VPAY_ROUTES.APP_DISPUTE_EVIDENCE(order.id)}>
                  Bổ sung chứng cứ
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href={VPAY_ROUTES.APP_DISPUTE_RESPOND(order.id)}>
                  Gửi giải trình
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <Card className="border-vpay-emerald/30">
            <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="emerald">
                    <Gavel className="h-3.5 w-3.5" />
                    Phán quyết Soroban
                  </Badge>
                  <StatusBadge status={order.phase} />
                  {decision.needsReturn && (
                    <Badge variant="warning">
                      <RotateCcw className="h-3 w-3" />
                      Yêu cầu hoàn trả hàng trước khi tất toán
                    </Badge>
                  )}
                </div>
                <CardTitle className="text-xl">{order.terms.title}</CardTitle>
                <CardDescription>
                  {decision.decidedAt
                    ? `Thời điểm ghi nhận: ${formatUnixTimestampVi(decision.decidedAt)}`
                    : `Escrow Revision #${order.revision}`}
                </CardDescription>
              </div>
              {decision.txHash && (
                <StellarTxBadge hash={decision.txHash} label="Decide Tx" />
              )}
            </CardHeader>

            <CardContent className="space-y-6">
              {/* Split Allocation */}
              <div className="grid gap-4 md:grid-cols-3">
                <div className="rounded-xl border border-border bg-surface-low/60 p-4">
                  <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                    Tổng ký quỹ ban đầu
                  </div>
                  <div className="mt-2">
                    <EscrowAmount
                      amount={getDealPrincipalMinor(order)}
                      asset={getDealAsset(order)}
                      vndAmount={getDealVndInfo(order).vndAmount}
                      vndLabelMode={getDealVndInfo(order).mode}
                      size="lg"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/5 p-4">
                  <div className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald-deep">
                    Phân bổ cho Người mua
                  </div>
                  <div className="mt-2">
                    <EscrowAmount
                      amount={decision.buyerShareStroops}
                      asset={getDealAsset(order)}
                      size="lg"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-surface-low/60 p-4">
                  <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                    Phân bổ cho Người bán
                  </div>
                  <div className="mt-2">
                    <EscrowAmount
                      amount={decision.sellerShareStroops}
                      asset={getDealAsset(order)}
                      size="lg"
                    />
                  </div>
                </div>
              </div>

              {decision.rationale && (
                <div className="rounded-xl border border-border bg-surface-lowest p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                    <Scale className="h-3.5 w-3.5 text-vpay-emerald" />
                    Căn cứ kết luận
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-vpay-ink">
                    {decision.rationale}
                  </p>
                </div>
              )}

              {/* Next Step Guidance */}
              {order.phase === "ReturnRequired" && (
                <Alert variant="warning">
                  <RotateCcw className="h-4 w-4" />
                  <AlertTitle>Bước tiếp theo: Người mua gửi trả hàng</AlertTitle>
                  <AlertDescription className="mt-2 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <span>
                      Theo phán quyết, tiền hoàn chỉ được giải ngân sau khi Người mua
                      gửi trả hàng và Người bán kiểm tra kiện hoàn. Hạn hoàn hàng:{" "}
                      {formatUnixTimestampVi(order.deadline)}.
                    </span>
                    {isBuyer && (
                      <Button variant="accent" size="sm" asChild>
                        <Link href={VPAY_ROUTES.APP_DISPUTE_RETURN_SUBMIT(order.id)}>
                          <SendToBack className="h-4 w-4" />
                          Khai vận đơn hoàn
                        </Link>
                      </Button>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {order.phase === "ReturnInspect" && (
                <Alert variant="emerald">
                  <PackageCheck className="h-4 w-4" />
                  <AlertTitle>Bước tiếp theo: Người bán kiểm tra hàng hoàn</AlertTitle>
                  <AlertDescription className="mt-2 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <span>
                      Kiện hoàn đã giao tới người bán. Vui lòng kiểm tra và xác nhận
                      quyết toán trước {formatUnixTimestampVi(order.deadline)}.
                    </span>
                    {isSeller && (
                      <Button variant="accent" size="sm" asChild>
                        <Link href={VPAY_ROUTES.APP_DISPUTE_RETURN_INSPECT(order.id)}>
                          Kiểm tra hàng hoàn
                        </Link>
                      </Button>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {isTerminalPhase(order.phase) && (
                <Alert variant="emerald">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertTitle>Đã hoàn tất quyết toán trên Stellar Testnet</AlertTitle>
                  <AlertDescription className="mt-1 flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                    Hợp đồng Soroban đã phân bổ số dư theo phán quyết và đóng giao dịch.
                  </AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
