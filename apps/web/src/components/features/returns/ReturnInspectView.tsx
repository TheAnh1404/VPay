"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FolderLock,
  PackageCheck,
  ShieldCheck,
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { PayoutSplitSummary } from "@/components/shared/PayoutSplitSummary";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TechDetails } from "@/components/shared/TechDetails";
import { DisputeSubNav } from "@/components/features/returns/DisputeSubNav";
import {
  getDealAsset,
  getDealPrincipalMinor,
} from "@/components/features/transactions/transaction-helpers";
import {
  extractDecisionSummary,
  getDealFxParams,
  getErrorMessage,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, getUnixCountdownParts } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS, phaseLabel } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";

interface ReturnInspectViewProps {
  disputeId: string;
}

export function ReturnInspectView({ disputeId }: ReturnInspectViewProps) {
  const { pushToast } = useToast();
  const { user } = useAccount();
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    disputeId,
    12000
  );

  const [disputeReason, setDisputeReason] = useState("");
  const [disputeRequest, setDisputeRequest] = useState("");
  const [releaseDialogOpen, setReleaseDialogOpen] = useState(false);
  const [disputeDialogOpen, setDisputeDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const fx = useMemo(() => (order ? getDealFxParams(order) : null), [order]);

  if (loading) return <StateDisplay variant="loading" />;

  if (error || !order || !fx) {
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
  const isSeller = order.seller === wallet;
  const returnShipment = order.shipments.find((s) => s.leg === "return");
  const decision = extractDecisionSummary(order);
  const countdown = getUnixCountdownParts(order.deadline);
  const canSellerAct = isSeller && order.phase === "ReturnInspect";
  const canSellerDispute = canSellerAct && !countdown.expired;
  const asset = getDealAsset(order);
  const principalStr = getDealPrincipalMinor(order);

  const handleConfirmReleaseReturn = async () => {
    setActionError(null);
    setActionSuccess(null);
    setBusy(true);
    try {
      if (!wallet) throw new Error("Không tìm thấy ví của giao dịch.");
      const res = await escrowService.invokeAction(order.id, wallet, {
        action: "release",
        confirm: true,
      });
      setReleaseDialogOpen(false);
      const msg = "Đã ký xác nhận nhận đủ hàng hoàn & quyết toán trên Stellar.";
      setActionSuccess(`${msg} (${res.hash.slice(0, 10)}...)`);
      pushToast({
        tone: "emerald",
        title: "Đã xác nhận hàng hoàn & quyết toán",
        description: "Hệ thống đang hoàn tất phân bổ tiền theo phán quyết.",
      });
      await refresh();
    } catch (err) {
      setActionError(
        getErrorMessage(err, "Không thể ký lệnh quyết toán hàng hoàn.")
      );
      setReleaseDialogOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleValidateSecondaryDispute = (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);
    if (!disputeReason.trim() || !disputeRequest.trim()) {
      setActionError("Vui lòng nhập đầy đủ lý do và yêu cầu xử lý.");
      return;
    }
    setDisputeDialogOpen(true);
  };

  const handleConfirmSecondaryDispute = async () => {
    setActionError(null);
    setActionSuccess(null);
    setBusy(true);
    try {
      if (!wallet) throw new Error("Không tìm thấy ví của giao dịch.");
      await escrowService.invokeAction(order.id, wallet, {
        action: "dispute",
        reason: disputeReason.trim(),
        request: disputeRequest.trim(),
      });
      setDisputeDialogOpen(false);
      setDisputeReason("");
      setDisputeRequest("");
      setActionSuccess(
        `Đã mở ${TERMS.RETURN_DISPUTED}. Hồ sơ đã khóa để ${TERMS.ARBITRATOR} tái phân xử.`
      );
      pushToast({
        tone: "emerald",
        title: `Đã mở ${TERMS.RETURN_DISPUTED}`,
        description: `${TERMS.ARBITRATOR} sẽ đánh giá lại chứng cứ kiện hoàn.`,
      });
      await refresh();
    } catch (err) {
      setActionError(
        getErrorMessage(err, `Không thể mở ${TERMS.RETURN_DISPUTED.toLowerCase()}.`)
      );
      setDisputeDialogOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <DisputeSubNav order={order} currentScreenLabel="Kiểm tra hàng hoàn" />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Seller Release Confirmation */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <PackageCheck className="h-4 w-4 text-vpay-emerald" />
                Xác nhận đã nhận đủ hàng hoàn &amp; Quyết toán
              </CardTitle>
              <CardDescription>
                Hạn kiểm tra hàng hoàn: {formatUnixTimestampVi(order.deadline)} (
                {countdown.expired ? "Đã hết hạn" : `Còn ${countdown.label}`})
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!canSellerAct ? (
                <Alert>
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>Không ở trạng thái kiểm tra hàng hoàn</AlertTitle>
                  <AlertDescription>
                    Thao tác này chỉ dành cho Người bán khi {TERMS.DEAL.toLowerCase()} ở giai đoạn{" "}
                    <strong>{phaseLabel("ReturnInspect")}</strong> (hiện tại:{" "}
                    <strong>{phaseLabel(order.phase)}</strong>).
                  </AlertDescription>
                </Alert>
              ) : (
                <>
                  <PayoutSplitSummary
                    asset={asset}
                    totalBaseUnits={principalStr}
                    buyerBaseUnits={decision.buyerShareStroops}
                    fxRateNum={fx.fxRateNum}
                    fxRateDen={fx.fxRateDen}
                    vndTotal={fx.vndTotal}
                    needsReturn={decision.needsReturn}
                  />

                  <Button
                    type="button"
                    variant="accent"
                    disabled={busy}
                    onClick={() => setReleaseDialogOpen(true)}
                  >
                    <ShieldCheck className="h-4 w-4" />
                    Xác nhận hàng hoàn &amp; Quyết toán
                  </Button>

                  <TechDetails summary="Chi tiết kỹ thuật khi xác nhận hàng hoàn">
                    <p>
                      Khi bạn đồng ý, hệ thống sẽ mở {TERMS.VARIAL_WALLET} để ký lệnh{" "}
                      <code className="font-mono-tabular">release</code> trên hợp đồng Soroban,
                      kết thúc giao dịch và phân bổ quỹ không thể đảo ngược.
                    </p>
                  </TechDetails>
                </>
              )}
            </CardContent>
          </Card>

          {/* Secondary Dispute Form (before deadline) */}
          {canSellerDispute && (
            <Card className="border-vpay-danger/30">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base text-vpay-danger">
                  <AlertTriangle className="h-4 w-4" />
                  Mở {TERMS.RETURN_DISPUTED}
                </CardTitle>
                <CardDescription>
                  Nếu hàng hoàn bị hư hỏng, thiếu linh kiện hoặc sai sản phẩm, hãy mở{" "}
                  {TERMS.RETURN_DISPUTED.toLowerCase()} trước khi hết hạn kiểm tra (
                  {formatUnixTimestampVi(order.deadline)}).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={handleValidateSecondaryDispute}
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <Label htmlFor="ret-dispute-reason">
                      Lý do hàng hoàn không đạt
                    </Label>
                    <Textarea
                      id="ret-dispute-reason"
                      rows={3}
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      placeholder="Ví dụ: Hàng hoàn bị nứt màn hình / sai số Serial..."
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="ret-dispute-request">
                      Đề xuất phân bổ / khấu trừ
                    </Label>
                    <Textarea
                      id="ret-dispute-request"
                      rows={2}
                      value={disputeRequest}
                      onChange={(e) => setDisputeRequest(e.target.value)}
                      placeholder={`Ví dụ: Đề nghị ${TERMS.ARBITRATOR} phân xử khấu trừ thiệt hại...`}
                      required
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button variant="outline" size="sm" className="min-h-9" asChild>
                      <Link href={VPAY_ROUTES.APP_DISPUTE_EVIDENCE(order.id)}>
                        <FolderLock className="h-4 w-4" />
                        Tải video/ảnh mở hộp hoàn trước
                      </Link>
                    </Button>
                    <Button type="submit" variant="destructive" disabled={busy}>
                      Tiếp tục: Mở {TERMS.RETURN_DISPUTED}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          {actionError && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Thao tác thất bại</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          )}

          {actionSuccess && (
            <Alert variant="emerald">
              <CheckCircle2 className="h-4 w-4" />
              <AlertTitle>{actionSuccess}</AlertTitle>
            </Alert>
          )}
        </div>

        {/* Right Info */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Truck className="h-4 w-4 text-vpay-emerald" />
              Vận đơn hàng hoàn
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {returnShipment ? (
              <div className="space-y-2 rounded-lg border border-border bg-surface-low/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="break-all font-mono-tabular font-semibold">
                    {returnShipment.tracking}
                  </span>
                  <StatusBadge status={returnShipment.status} />
                </div>
                {returnShipment.last_at > 0 && (
                  <div className="text-vpay-muted">
                    Cập nhật: {formatUnixTimestampVi(returnShipment.last_at)}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-vpay-muted">Chưa ghi nhận vận đơn hoàn.</p>
            )}

            <div className="rounded-lg border border-border p-3">
              <div className="flex items-center gap-1.5 font-semibold text-vpay-ink">
                <Clock className="h-3.5 w-3.5 text-amber-600" />
                Hạn kiểm tra
              </div>
              <div className="mt-1 font-mono-tabular text-sm font-bold text-vpay-ink">
                {countdown.expired ? "Đã hết hạn" : countdown.label}
              </div>
              <div className="text-vpay-muted">
                {formatUnixTimestampVi(order.deadline)}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Confirm Release Dialog */}
      <ConfirmActionDialog
        open={releaseDialogOpen}
        onOpenChange={(open) => {
          if (!open && !busy) setReleaseDialogOpen(false);
        }}
        title="Xác nhận nhận đủ hàng hoàn & Quyết toán"
        description={`Bạn sắp ký xác nhận trên ${TERMS.VARIAL_WALLET} để hoàn tất phân bổ khoản tiền ký quỹ theo phán quyết.`}
        tone="financial"
        confirmLabel={`Ký ${TERMS.VARIAL_WALLET} & Quyết toán`}
        busy={busy}
        acknowledgeLabel="Tôi (Người bán) xác nhận đã kiểm tra hàng hoàn đạt yêu cầu và hiểu rằng lệnh quyết toán là không thể đảo ngược."
        onConfirm={handleConfirmReleaseReturn}
      >
        <PayoutSplitSummary
          asset={asset}
          totalBaseUnits={principalStr}
          buyerBaseUnits={decision.buyerShareStroops}
          fxRateNum={fx.fxRateNum}
          fxRateDen={fx.fxRateDen}
          vndTotal={fx.vndTotal}
          needsReturn={decision.needsReturn}
        />
      </ConfirmActionDialog>

      {/* Confirm Secondary Dispute Dialog */}
      <ConfirmActionDialog
        open={disputeDialogOpen}
        onOpenChange={(open) => {
          if (!open && !busy) setDisputeDialogOpen(false);
        }}
        title={`Xác nhận mở ${TERMS.RETURN_DISPUTED}`}
        description={`Hồ sơ sẽ bị khóa quyết toán và chuyển lại cho ${TERMS.ARBITRATOR} đánh giá kiện hàng hoàn.`}
        tone="destructive"
        confirmLabel={`Ký mở ${TERMS.RETURN_DISPUTED}`}
        busy={busy}
        onConfirm={handleConfirmSecondaryDispute}
      >
        <div className="space-y-2 text-xs">
          <div>
            <span className="font-semibold text-vpay-muted">Lý do:</span>
            <p className="mt-0.5 whitespace-pre-wrap text-vpay-ink">
              {disputeReason.trim()}
            </p>
          </div>
          <div>
            <span className="font-semibold text-vpay-muted">Yêu cầu xử lý:</span>
            <p className="mt-0.5 whitespace-pre-wrap text-vpay-ink">
              {disputeRequest.trim()}
            </p>
          </div>
        </div>
      </ConfirmActionDialog>
    </div>
  );
}
