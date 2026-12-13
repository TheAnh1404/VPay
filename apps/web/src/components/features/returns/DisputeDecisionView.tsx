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
import { PayoutSplitSummary } from "@/components/shared/PayoutSplitSummary";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { TechDetails } from "@/components/shared/TechDetails";
import {
  getDealAsset,
  getDealPrincipalMinor,
} from "@/components/features/transactions/transaction-helpers";
import {
  extractDecisionSummary,
  getDealFxParams,
  isTerminalPhase,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS, phaseLabel } from "@/lib/terminology";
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
  const fx = useMemo(() => (order ? getDealFxParams(order) : null), [order]);

  if (loading) return <StateDisplay variant="loading" />;

  if (error || !order || !decision || !fx) {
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

  const returnFeePayerLabel =
    decision.returnFeePayer === "buyer"
      ? "Người mua chịu phí vận chuyển hoàn"
      : decision.returnFeePayer === "seller"
        ? "Người bán chịu phí vận chuyển hoàn"
        : "Theo điều khoản hoàn trả đã cam kết giữa hai bên";

  return (
    <div className="space-y-6">
      <DisputeSubNav
        order={order}
        currentScreenLabel={`Phán quyết ${TERMS.ARBITRATOR}`}
      />

      {!decision.hasDecision ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="h-4 w-4 text-amber-600" />
              Hồ sơ chưa có phán quyết chính thức
            </CardTitle>
            <CardDescription>
              Trạng thái hiện tại:{" "}
              <strong className="text-vpay-ink">{phaseLabel(order.phase)}</strong>.{" "}
              {order.assigned
                ? `${TERMS.ARBITRATOR} phụ trách: ${truncateMiddle(order.assigned, 6, 4)}.`
                : `Đang chờ Quản trị viên phân công ${TERMS.ARBITRATOR}.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {order.juryCase && (
              <Alert variant="info">
                <Scale className="h-4 w-4" />
                <AlertTitle>Quy trình {TERMS.JURY} &amp; {TERMS.ARBITRATOR}</AlertTitle>
                <AlertDescription className="text-xs">
                  {order.juryCase.status === "Resolved"
                    ? `${TERMS.JURY} đã bỏ phiếu (${order.juryCase.buyerVotes} - ${order.juryCase.sellerVotes}). Đang chờ ${TERMS.ARBITRATOR} ký xác nhận phán quyết cuối cùng trên Stellar.`
                    : `Hồ sơ đang được ${TERMS.JURY} xét xử. Sau khi Hội đồng bỏ phiếu xong, ${TERMS.ARBITRATOR} vẫn ký xác nhận phán quyết cuối cùng trên Stellar.`}
                </AlertDescription>
              </Alert>
            )}

            {decision.draftNote && (
              <Alert>
                <Gavel className="h-4 w-4" />
                <AlertTitle>Dự thảo ghi nhận gần nhất</AlertTitle>
                <AlertDescription>{decision.draftNote}</AlertDescription>
              </Alert>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" className="min-h-9" asChild>
                <Link href={VPAY_ROUTES.APP_DISPUTE_EVIDENCE(order.id)}>
                  Bổ sung bằng chứng
                </Link>
              </Button>
              <Button variant="outline" size="sm" className="min-h-9" asChild>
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
                    Phán quyết chính thức ({TERMS.ARBITRATOR})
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
                    : `Phiên bản hồ sơ #${order.revision}`}
                </CardDescription>
              </div>
              {decision.txHash && (
                <StellarTxBadge hash={decision.txHash} label="Giao dịch phán quyết" />
              )}
            </CardHeader>

            <CardContent className="space-y-5">
              {/* Split Allocation with Buyer + Seller + VND */}
              <PayoutSplitSummary
                asset={getDealAsset(order)}
                totalBaseUnits={getDealPrincipalMinor(order)}
                buyerBaseUnits={decision.buyerShareStroops}
                fxRateNum={fx.fxRateNum}
                fxRateDen={fx.fxRateDen}
                vndTotal={fx.vndTotal}
                needsReturn={decision.needsReturn}
              />

              {/* Return requirement & Return fee payer */}
              {decision.needsReturn && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-50/70 p-4 text-xs">
                  <div className="flex items-start gap-2.5">
                    <Truck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <div>
                      <div className="font-semibold text-vpay-ink">
                        Điều kiện hoàn hàng &amp; Bên chịu phí vận chuyển hoàn
                      </div>
                      <p className="mt-0.5 text-vpay-muted">
                        {returnFeePayerLabel}
                      </p>
                    </div>
                  </div>
                  <Badge variant="warning">
                    {decision.returnFeePayer === "buyer"
                      ? "Phí hoàn: Người mua"
                      : decision.returnFeePayer === "seller"
                        ? "Phí hoàn: Người bán"
                        : "Theo cam kết ban đầu"}
                  </Badge>
                </div>
              )}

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
                      Theo phán quyết, tiền hoàn chỉ được {TERMS.REFUND.toLowerCase()} sau
                      khi Người mua gửi trả hàng và Người bán kiểm tra kiện hoàn. Hạn hoàn
                      hàng: {formatUnixTimestampVi(order.deadline)}.
                    </span>
                    {isBuyer && (
                      <Button variant="accent" size="sm" className="min-h-9" asChild>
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
                      Kiện hoàn đã giao tới Người bán. Vui lòng kiểm tra và xác nhận quyết
                      toán trước {formatUnixTimestampVi(order.deadline)}.
                    </span>
                    {isSeller && (
                      <Button variant="accent" size="sm" className="min-h-9" asChild>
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
                  <AlertTitle>Đã hoàn tất quyết toán trên sổ cái Stellar</AlertTitle>
                  <AlertDescription className="mt-1 flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-vpay-emerald" />
                    Hợp đồng ký quỹ đã phân bổ số dư theo phán quyết và đóng giao dịch.
                  </AlertDescription>
                </Alert>
              )}

              <TechDetails summary="Chi tiết kỹ thuật phán quyết">
                <div>Phiên bản hợp đồng: <code className="font-mono-tabular">#{order.revision}</code></div>
                {decision.txHash && (
                  <div className="break-all">Tx Hash: <code className="font-mono-tabular">{decision.txHash}</code></div>
                )}
              </TechDetails>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
