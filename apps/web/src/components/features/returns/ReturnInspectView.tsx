"use client";

import React, { useState } from "react";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DisputeSubNav } from "@/components/features/returns/DisputeSubNav";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { getDealAsset } from "@/components/features/transactions/transaction-helpers";
import {
  extractDecisionSummary,
  getErrorMessage,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, getUnixCountdownParts } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";

interface ReturnInspectViewProps {
  disputeId: string;
}

export function ReturnInspectView({ disputeId }: ReturnInspectViewProps) {
  const { user } = useAccount();
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    disputeId,
    12000
  );

  const [confirmedIrreversible, setConfirmedIrreversible] = useState(false);
  const [disputeReason, setDisputeReason] = useState("");
  const [disputeRequest, setDisputeRequest] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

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
  const isSeller = order.seller === wallet;
  const returnShipment = order.shipments.find((s) => s.leg === "return");
  const decision = extractDecisionSummary(order);
  const countdown = getUnixCountdownParts(order.deadline);
  const canSellerAct = isSeller && order.phase === "ReturnInspect";
  const canSellerDispute = canSellerAct && !countdown.expired;

  const handleReleaseReturn = async () => {
    if (!confirmedIrreversible) return;
    setActionError(null);
    setActionSuccess(null);
    setBusy(true);
    try {
      if (!wallet) throw new Error("Không tìm thấy ví của giao dịch.");
      const res = await escrowService.invokeAction(order.id, wallet, {
        action: "release",
        confirm: true,
      });
      setActionSuccess(`Đã ký lệnh quyết toán hàng hoàn (${res.hash}).`);
      await refresh();
    } catch (err) {
      setActionError(
        getErrorMessage(err, "Không thể ký lệnh release trên Soroban.")
      );
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSecondaryDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);
    if (!disputeReason.trim() || !disputeRequest.trim()) {
      setActionError("Vui lòng nhập đầy đủ lý do và yêu cầu xử lý.");
      return;
    }
    setBusy(true);
    try {
      if (!wallet) throw new Error("Không tìm thấy ví của giao dịch.");
      const res = await escrowService.invokeAction(order.id, wallet, {
        action: "dispute",
        reason: disputeReason.trim(),
        request: disputeRequest.trim(),
      });
      setActionSuccess(
        `Đã mở khiếu nại hàng hoàn ReturnDisputed (${res.hash}).`
      );
      await refresh();
    } catch (err) {
      setActionError(
        getErrorMessage(err, "Không thể mở khiếu nại thứ cấp.")
      );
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
                Xác nhận đã nhận đủ hàng hoàn & Quyết toán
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
                    Thao tác này chỉ dành cho Người bán khi giao dịch ở pha{" "}
                    <code className="font-mono-tabular">ReturnInspect</code>.
                  </AlertDescription>
                </Alert>
              ) : (
                <>
                  <div className="grid gap-3 rounded-lg border border-border bg-surface-low/60 p-4 sm:grid-cols-2">
                    <div>
                      <div className="text-xs text-vpay-muted">
                        Hoàn về Người mua
                      </div>
                      <EscrowAmount
                        amount={decision.buyerShareStroops}
                        asset={getDealAsset(order)}
                        size="md"
                      />
                    </div>
                    <div>
                      <div className="text-xs text-vpay-muted">
                        Thanh toán Người bán
                      </div>
                      <EscrowAmount
                        amount={decision.sellerShareStroops}
                        asset={getDealAsset(order)}
                        size="md"
                      />
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-lg border border-border p-3">
                    <Checkbox
                      id="confirm-return-release"
                      checked={confirmedIrreversible}
                      onCheckedChange={(v) =>
                        setConfirmedIrreversible(Boolean(v))
                      }
                    />
                    <Label
                      htmlFor="confirm-return-release"
                      className="text-xs leading-relaxed text-vpay-ink"
                    >
                      Tôi (Người bán) xác nhận đã kiểm tra hàng hoàn đạt yêu cầu và
                      đồng ý ký lệnh <code className="font-mono-tabular">release</code>{" "}
                      trên Stellar Soroban (không thể đảo ngược).
                    </Label>
                  </div>

                  <Button
                    type="button"
                    variant="accent"
                    disabled={busy || !confirmedIrreversible}
                    onClick={handleReleaseReturn}
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {busy ? "Đang ký Varial..." : "Xác nhận hàng hoàn & Quyết toán"}
                  </Button>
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
                  Khiếu nại sự cố hàng hoàn (ReturnDisputed)
                </CardTitle>
                <CardDescription>
                  Nếu hàng hoàn bị hư hỏng, thiếu linh kiện hoặc sai sản phẩm, hãy mở
                  khiếu nại trước khi hết hạn kiểm tra ({formatUnixTimestampVi(order.deadline)}).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleOpenSecondaryDispute} className="space-y-4">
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
                      placeholder="Ví dụ: Đề nghị Trọng tài phân xử khấu trừ thiệt hại..."
                      required
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button variant="outline" size="sm" asChild>
                      <Link href={VPAY_ROUTES.APP_DISPUTE_EVIDENCE(order.id)}>
                        <FolderLock className="h-4 w-4" />
                        Tải video/ảnh mở hộp hoàn trước
                      </Link>
                    </Button>
                    <Button type="submit" variant="destructive" disabled={busy}>
                      Ký mở khiếu nại hàng hoàn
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
                <div className="flex items-center justify-between">
                  <span className="font-mono-tabular font-semibold">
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
    </div>
  );
}
