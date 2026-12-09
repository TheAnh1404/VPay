"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronRight,
  Edit3,
  FileCheck2,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Truck,
  Wallet,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOptionalAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealRoleForAddress,
  getDealVndInfo,
  getLiveLabel,
} from "@/components/features/transactions/transaction-helpers";
import {
  formatBaseUnitsInput,
  parseAssetToBaseUnits,
  parseVndInteger,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import type { LiveOrder, PricingMode } from "@/types/vpay";

interface TransactionCancelViewProps {
  txId: string;
}

export function TransactionCancelView({ txId }: TransactionCancelViewProps) {
  const router = useRouter();
  const session = useOptionalAccount();
  const user = session?.user;

  const [order, setOrder] = useState<LiveOrder | null>(null);
  const wallet = walletForDeal(user, order);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [txHash, setTxHash] = useState("");
  const [cancelReasonNote, setCancelReasonNote] = useState("");

  // Editable terms state (seller in AwaitingBuyer | Reserved)
  const [showTermsEditor, setShowTermsEditor] = useState(false);
  const [title, setTitle] = useState("");
  const [editPricingMode, setEditPricingMode] = useState<PricingMode>("USDC_FIXED");
  const [amountInput, setAmountInput] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [condition, setCondition] = useState("");
  const [description, setDescription] = useState("");
  const [commitments, setCommitments] = useState("");
  const [returnTerms, setReturnTerms] = useState("");
  const [inspectionSec, setInspectionSec] = useState(259200);
  const [shipWindowSec, setShipWindowSec] = useState(172800);

  async function handleSellerApproveRefund() {
    if (!wallet || !order) return;
    if (
      !window.confirm(
        `Xác nhận chưa bàn giao vận chuyển và hoàn trả 100% khoản ký quỹ ${getDealAsset(order)} về ví người mua ngay trên Stellar?`
      )
    ) {
      return;
    }
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      const res = await escrowService.approveCancelRefund(order.id, {
        walletAddress: wallet,
        content:
          cancelReasonNote.trim() ||
          "Người bán xác nhận chưa bàn giao và đồng ý hoàn 100% tiền cho người mua.",
      });
      if (res.refund?.hash) setTxHash(res.refund.hash);
      setOrder(res.deal);
      if (res.deal.phase === "Refunded" || res.refund?.refunded) {
        setNotice(
          `Đã xác nhận hủy đơn và hoàn 100% ${getDealAsset(res.deal)} về ví người mua thành công (Refunded).`
        );
      } else if (res.refund?.error) {
        setActionError(res.refund.error);
      } else {
        setNotice(
          "Đã ghi nhận xác nhận chưa bàn giao. Lệnh hoàn tiền đang được đối soát trên Stellar Testnet."
        );
      }
      setCancelReasonNote("");
    } catch (cause) {
      setActionError(
        cause instanceof Error
          ? cause.message
          : "Không thể thực hiện xác nhận hoàn tiền."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCancellationResponse(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!wallet || !order) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const handover = fields.get("handover") === "yes";
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      const res = await escrowService.respondToCancellation(order.id, {
        walletAddress: wallet,
        content: String(fields.get("content") ?? ""),
        handover,
      });
      if (res.refund?.hash) setTxHash(res.refund.hash);
      form.reset();
      await loadDeal();
      setNotice(
        handover
          ? "Đã ghi nhận thông báo đã bàn giao hàng. Nếu người mua không đồng ý, vụ việc có thể chuyển sang khiếu nại."
          : res.refund?.refunded
            ? `Đã xác nhận hủy và hoàn 100% ${getDealAsset(order)} về ví người mua (Refunded).`
            : "Đã ghi nhận xác nhận chưa bàn giao và xếp lịch hoàn tiền trên Stellar."
      );
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Chưa thể gửi phản hồi.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReconcileRefund() {
    if (!order) return;
    setBusy(true);
    setActionError("");
    try {
      const refreshed = await escrowService.reconcileDeal(order.id, wallet);
      setOrder(refreshed);
      if (refreshed.phase === "Refunded") {
        setNotice(
          `Stellar đã xác nhận hoàn 100% ${getDealAsset(refreshed)} về ví người mua (Refunded).`
        );
      } else {
        setNotice("Đã đồng bộ trạng thái mới nhất từ sổ cái Stellar Testnet.");
      }
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Không thể đối soát trạng thái hoàn tiền."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleBuyerClaimRefund() {
    if (!order || !wallet) return;
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      const res = await escrowService.invokeAction(order.id, wallet, {
        action: "claim",
      });
      setTxHash(res.hash);
      const refreshed = await escrowService.reconcileDeal(order.id, wallet);
      setOrder(refreshed);
      setNotice(
        `Đã ký nhận (Claim) tiền hoàn ${getDealAsset(refreshed)} về ví thành công.`
      );
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Chưa hoàn tất lệnh ký nhận tiền hoàn."
      );
    } finally {
      setBusy(false);
    }
  }

  const loadDeal = useCallback(async () => {
    setError("");
    try {
      const data = await escrowService.getDeal(txId);
      setOrder(data);
      setTitle(data.terms.title);
      const rawMode = data.pricingMode || data.terms.pricingMode;
      const resolvedMode: PricingMode =
        rawMode === "VND_QUOTED"
          ? "VND_QUOTED"
          : getDealAsset(data) === "USDC"
            ? "USDC_FIXED"
            : "XLM_FIXED";
      setEditPricingMode(resolvedMode);
      setAmountInput(
        resolvedMode === "VND_QUOTED"
          ? data.quotedVnd || data.terms.amountVnd || ""
          : formatBaseUnitsInput(getDealPrincipalMinor(data))
      );
      setQuantity(data.terms.quantity);
      setCondition(data.terms.condition || "");
      setDescription(data.terms.description || "");
      setCommitments(data.terms.commitments);
      setReturnTerms(data.terms.returnTerms);
      setInspectionSec(data.terms.inspection);
      setShipWindowSec(data.terms.ship_window);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải thông tin giao dịch."
      );
    } finally {
      setLoading(false);
    }
  }, [txId]);

  useEffect(() => {
    setLoading(true);
    void loadDeal();
  }, [loadDeal]);

  const handleSellerCancel = async () => {
    if (!order) return;
    if (
      !window.confirm(
        "Xác nhận hủy vĩnh viễn giao dịch này trước khi ký quỹ?"
      )
    ) {
      return;
    }
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      await escrowService.cancelDeal(order.id, wallet);
      await loadDeal();
      setNotice("Giao dịch đã được hủy thành công (Cancelled).");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Không thể hủy giao dịch."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleBuyerLeave = async () => {
    if (!order) return;
    if (
      !window.confirm(
        "Rời khỏi giao dịch và nhả lượt giữ chỗ hiện tại? Giao dịch sẽ quay về Chờ người mua."
      )
    ) {
      return;
    }
    setBusy(true);
    setActionError("");
    try {
      await escrowService.leaveDeal(order.id, wallet);
      router.replace(VPAY_ROUTES.APP_TRANSACTIONS());
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Không thể rời giao dịch."
      );
      setBusy(false);
    }
  };

  const handleBuyerRequestCancel = async () => {
    if (!order || !wallet) return;
    if (
      !window.confirm(
        `Ký lệnh yêu cầu hủy trên Stellar Soroban? Nếu người bán chưa bàn giao hàng cho đơn vị vận chuyển, ${getDealAsset(order)} sẽ được hoàn 100%.`
      )
    ) {
      return;
    }
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      const res = await escrowService.invokeAction(order.id, wallet, {
        action: "request_cancel",
      });
      setTxHash(res.hash);
      await loadDeal();
      setNotice(
        "Đã gửi yêu cầu hủy lên Stellar Testnet. Trạng thái chuyển sang Chờ xác minh hủy (CancelPending)."
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Không thể ký yêu cầu hủy."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTerms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setActionError("");
    setNotice("");
    const assetCode = getDealAsset(order);
    const isVndMode = editPricingMode === "VND_QUOTED";
    let parsedValue = "0";
    try {
      if (isVndMode) {
        parsedValue = parseVndInteger(amountInput);
      } else {
        parsedValue = parseAssetToBaseUnits(amountInput, assetCode);
        if (BigInt(parsedValue) <= 0n) {
          throw new Error(`Giá trị phải lớn hơn 0 ${assetCode}.`);
        }
      }
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : `Số ${isVndMode ? "VND" : assetCode} không hợp lệ.`
      );
      return;
    }

    if (
      !window.confirm(
        "Lưu phiên bản điều khoản mới? Giao dịch sẽ chuyển về AwaitingBuyer và người mua cần chấp nhận lại."
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      await escrowService.updateDealTerms(order.id, {
        walletAddress: wallet,
        version: order.version,
        title: title.trim(),
        description: description.trim(),
        quantity,
        condition: condition.trim(),
        commitments: commitments.trim(),
        returnTerms: returnTerms.trim(),
        pricingMode: editPricingMode,
        escrowAsset: assetCode,
        ...(isVndMode ? { amountVnd: parsedValue } : { amount: parsedValue }),
        inspection: inspectionSec,
        ship_window: shipWindowSec,
      });
      setShowTermsEditor(false);
      await loadDeal();
      setNotice(
        "Đã phát hành phiên bản điều khoản mới. Hãy chia sẻ lại lời mời nếu cần."
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Không thể cập nhật điều khoản."
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <StateDisplay variant="loading" />;
  }

  if (error || !order) {
    return (
      <StateDisplay
        variant="not_found"
        title={`Không tìm thấy giao dịch #${txId}`}
        description={error || "Giao dịch không tồn tại."}
        actionLabel="Về danh sách giao dịch"
        actionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
      />
    );
  }

  const role = getDealRoleForAddress(order, wallet);
  const isSeller = role === "SELLER";
  const isBuyer = role === "BUYER";
  const canSellerEditOrCancel =
    isSeller && ["AwaitingBuyer", "Reserved"].includes(order.phase);
  const canBuyerLeave = isBuyer && order.phase === "Reserved";
  const canBuyerRequestCancel = isBuyer && order.phase === "Funded";
  const latestCancelEvent = [...(order.history ?? [])]
    .reverse()
    .find((ev) => ev.kind === "CancelResponse");
  let latestCancelResponse: { handover?: boolean; content?: string } | null = null;
  if (latestCancelEvent) {
    try {
      latestCancelResponse = JSON.parse(latestCancelEvent.body) as {
        handover?: boolean;
        content?: string;
      };
    } catch {
      latestCancelResponse = null;
    }
  }
  const refundReceipt =
    [...(order.ledgerReceipts ?? [])]
      .reverse()
      .find((r) => r.phase === "Refunded") ??
    [...(order.receipts ?? [])]
      .reverse()
      .find((r) => r.action === "cancel");
  const hasBuyerUnclaimed =
    isBuyer && BigInt(order.financial.buyerUnclaimedMinor ?? "0") > 0n;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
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
            Hủy đơn &amp; Hoàn tiền
          </span>
        </div>

        <Button asChild size="sm" variant="outline">
          <Link href={VPAY_ROUTES.APP_TX_DETAIL(order.id)}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Quay lại chi tiết đơn
          </Link>
        </Button>
      </div>

      {/* Deal Summary Card */}
      <Card>
        <CardContent className="flex flex-col justify-between gap-4 p-6 sm:flex-row sm:items-center">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={order.phase} />
              <Badge variant="outline" className="font-mono-tabular">
                v{order.version}
              </Badge>
            </div>
            <h1 className="text-xl font-bold text-vpay-ink">
              {order.terms.title}
            </h1>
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
          <AlertTitle>Cập nhật thành công</AlertTitle>
          <AlertDescription className="space-y-2 text-xs">
            <p>{notice}</p>
            {txHash && <StellarTxBadge hash={txHash} label="Soroban Tx" />}
          </AlertDescription>
        </Alert>
      )}

      {actionError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs">{actionError}</AlertDescription>
        </Alert>
      )}

      {/* Phase-specific Cancellation / Leave / Edit Panels */}
      {canSellerEditOrCancel && (
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Ban className="h-4 w-4 text-vpay-danger" />
                Hủy giao dịch trước khi ký quỹ
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-4 text-xs">
              <p className="leading-relaxed text-vpay-muted">
                Giao dịch đang ở pha <strong>{getLiveLabel(order.phase)}</strong>{" "}
                và chưa khóa {getDealAsset(order)} trên Stellar. Người bán có
                thể hủy ngay giao dịch này.
              </p>
              <Button
                type="button"
                variant="destructive"
                disabled={busy}
                onClick={() => void handleSellerCancel()}
              >
                <Ban className="h-4 w-4" />
                {busy ? "Đang xử lý..." : "Xác nhận hủy giao dịch"}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Edit3 className="h-4 w-4 text-vpay-emerald" />
                Chỉnh sửa điều khoản trước ký quỹ
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-4 text-xs">
              <p className="leading-relaxed text-vpay-muted">
                Nếu cần điều chỉnh giá trị ký quỹ, mô tả hoặc thời hạn, bạn có
                thể tạo phiên bản điều khoản mới (v{order.version + 1}) và xóa
                lượt giữ chỗ hiện tại.
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setShowTermsEditor((prev) => !prev)}
              >
                <Edit3 className="h-4 w-4" />
                {showTermsEditor ? "Đóng biểu mẫu sửa" : "Sửa điều khoản"}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {showTermsEditor && canSellerEditOrCancel && (
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="text-base">
              Cập nhật điều khoản (tạo phiên bản v{order.version + 1})
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-5">
            <form onSubmit={handleSaveTerms} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="edit-title">Tên hàng hóa</Label>
                <Input
                  id="edit-title"
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>

              {getDealAsset(order) === "USDC" && (
                <div className="space-y-2">
                  <Label>Chế độ định giá (USDC)</Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(
                      [
                        {
                          mode: "USDC_FIXED" as const,
                          label: "Cố định bằng USDC",
                        },
                        {
                          mode: "VND_QUOTED" as const,
                          label: "Niêm yết VND (khóa USDC khi mua)",
                        },
                      ]
                    ).map((opt) => (
                      <button
                        key={opt.mode}
                        type="button"
                        onClick={() => {
                          setEditPricingMode(opt.mode);
                          setAmountInput("");
                        }}
                        className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                          editPricingMode === opt.mode
                            ? "border-primary bg-surface-lowest text-vpay-ink ring-1 ring-primary/20"
                            : "border-border bg-surface-low/50 text-vpay-muted hover:text-vpay-ink"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="edit-amount">
                    {editPricingMode === "VND_QUOTED"
                      ? "Giá trị niêm yết (VND)"
                      : `Giá trị (${getDealAsset(order)})`}
                  </Label>
                  <Input
                    id="edit-amount"
                    inputMode={editPricingMode === "VND_QUOTED" ? "numeric" : "decimal"}
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    className="font-mono-tabular"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-qty">Số lượng</Label>
                  <Input
                    id="edit-qty"
                    type="number"
                    min={1}
                    value={quantity}
                    onChange={(e) =>
                      setQuantity(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="font-mono-tabular"
                    required
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-condition">Tình trạng</Label>
                <Input
                  id="edit-condition"
                  value={condition}
                  onChange={(e) => setCondition(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-desc">Mô tả</Label>
                <Textarea
                  id="edit-desc"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-commit">Cam kết</Label>
                <Textarea
                  id="edit-commit"
                  rows={2}
                  value={commitments}
                  onChange={(e) => setCommitments(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-return">Điều kiện trả hàng</Label>
                <Textarea
                  id="edit-return"
                  rows={2}
                  value={returnTerms}
                  onChange={(e) => setReturnTerms(e.target.value)}
                  required
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="edit-inspect">Hậu kiểm (giây)</Label>
                  <Input
                    id="edit-inspect"
                    type="number"
                    min={1}
                    value={inspectionSec}
                    onChange={(e) =>
                      setInspectionSec(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="font-mono-tabular"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-ship">Hạn gửi hàng (giây)</Label>
                  <Input
                    id="edit-ship"
                    type="number"
                    min={1}
                    value={shipWindowSec}
                    onChange={(e) =>
                      setShipWindowSec(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="font-mono-tabular"
                    required
                  />
                </div>
              </div>

              <Button type="submit" variant="accent" disabled={busy}>
                {busy ? "Đang lưu..." : "Phát hành phiên bản điều khoản mới"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {canBuyerLeave && (
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <LogOut className="h-4 w-4 text-amber-700" />
              Rời khỏi lượt giữ chỗ (Reserved)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-4 text-xs">
            <p className="leading-relaxed text-vpay-muted">
              Bạn chưa ký nạp {getDealAsset(order)} lên Stellar. Nếu không tiếp
              tục giao dịch, hãy rời lượt giữ chỗ để giao dịch quay lại trạng
              thái Chờ người mua.
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void handleBuyerLeave()}
            >
              <LogOut className="h-4 w-4" />
              {busy ? "Đang xử lý..." : "Rời giao dịch"}
            </Button>
          </CardContent>
        </Card>
      )}

      {canBuyerRequestCancel && (
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-4 w-4 text-amber-700" />
              Yêu cầu hủy đơn &amp; Hoàn 100% {getDealAsset(order)} (request_cancel)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-4 text-xs">
            <div className="grid gap-3 rounded-xl border border-border bg-surface-low p-4 sm:grid-cols-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                  Số tiền dự kiến hoàn trả
                </div>
                <div className="mt-1">
                  <EscrowAmount
                    amount={order.financial.lockedMinor || getDealPrincipalMinor(order)}
                    asset={getDealAsset(order)}
                    size="sm"
                  />
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                  Ví nhận hoàn tiền (Người mua)
                </div>
                <div className="mt-1 font-mono-tabular font-semibold text-vpay-ink">
                  {order.buyer ? truncateMiddle(order.buyer, 8, 6) : "—"}
                </div>
              </div>
            </div>

            <Alert variant="info">
              <Truck className="h-4 w-4" />
              <AlertTitle>
                Quy trình hoàn tiền tự động 2 bước trên Soroban
              </AlertTitle>
              <AlertDescription className="mt-1 space-y-1 text-xs">
                <p>
                  1. Bạn ký lệnh{" "}
                  <code className="rounded bg-surface-container px-1 py-0.5 font-mono-tabular text-vpay-ink">
                    request_cancel
                  </code>{" "}
                  bằng ví Varial -&gt; đơn chuyển sang{" "}
                  <strong>Chờ xác minh hủy (CancelPending)</strong>.
                </p>
                <p>
                  2. Khi người bán xác nhận chưa gửi hàng (hoặc vận chuyển xác
                  nhận{" "}
                  <code className="rounded bg-surface-container px-1 py-0.5 font-mono-tabular text-vpay-ink">
                    NoHandover
                  </code>
                  ), hợp đồng Soroban tự động chuyển trạng thái{" "}
                  <strong>Refunded</strong> và hoàn trả 100%{" "}
                  {getDealAsset(order)} về ví của bạn.
                </p>
              </AlertDescription>
            </Alert>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => void handleBuyerRequestCancel()}
            >
              <Ban className="h-4 w-4" />
              {busy ? "Đang mở ví Varial..." : "Ký yêu cầu hủy & hoàn tiền"}
            </Button>
          </CardContent>
        </Card>
      )}

      {order.phase === "CancelPending" && (isBuyer || isSeller) && (
        <div className="space-y-6">
          <Card className="border-amber-500/30">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldAlert className="h-4 w-4 text-amber-700" />
                Đơn đang chờ xác nhận hoàn tiền (CancelPending)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-4 text-xs">
              <div className="grid gap-3 rounded-xl border border-border bg-surface-low p-4 sm:grid-cols-2">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                    Khoản tiền đang khóa chờ hoàn (100%)
                  </div>
                  <div className="mt-1">
                    <EscrowAmount
                      amount={order.financial.lockedMinor || getDealPrincipalMinor(order)}
                      asset={getDealAsset(order)}
                      size="sm"
                    />
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                    Ví nhận hoàn tiền
                  </div>
                  <div className="mt-1 font-mono-tabular font-semibold text-vpay-ink">
                    {order.buyer ? truncateMiddle(order.buyer, 8, 6) : "—"}
                  </div>
                </div>
              </div>

              {latestCancelResponse && (
                <Alert variant={latestCancelResponse.handover ? "warning" : "info"}>
                  <AlertTitle>Phản hồi gần nhất từ người bán</AlertTitle>
                  <AlertDescription className="text-xs">
                    <strong>
                      {latestCancelResponse.handover
                        ? "Đã báo bàn giao vận chuyển: "
                        : "Đã xác nhận chưa bàn giao: "}
                    </strong>
                    {String(latestCancelResponse.content ?? "")}
                  </AlertDescription>
                </Alert>
              )}

              {isSeller && (
                <div className="space-y-3 rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/[0.04] p-4">
                  <div className="text-sm font-semibold text-vpay-ink">
                    Bước 1: Đồng ý hủy &amp; Hoàn 100% tiền cho người mua
                  </div>
                  <p className="text-vpay-muted">
                    Nếu bạn chưa bàn giao hàng cho đơn vị vận chuyển, bấm nút dưới
                    đây để hệ thống gửi lệnh <code className="font-mono-tabular">cancel</code> lên
                    hợp đồng Soroban và hoàn 100% {getDealAsset(order)} về ví người mua ngay.
                  </p>
                  <div className="space-y-1.5">
                    <Label htmlFor="approve-refund-note">Ghi chú hoàn tiền (tuỳ chọn)</Label>
                    <Input
                      id="approve-refund-note"
                      value={cancelReasonNote}
                      onChange={(e) => setCancelReasonNote(e.target.value)}
                      placeholder="Ví dụ: Chưa bàn giao kiện, đồng ý hoàn 100% tiền cho người mua"
                      maxLength={500}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="accent"
                    disabled={busy}
                    onClick={() => void handleSellerApproveRefund()}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {busy
                      ? "Đang thực thi hoàn tiền trên Stellar..."
                      : `Xác nhận chưa gửi hàng & Hoàn 100% ${getDealAsset(order)}`}
                  </Button>
                </div>
              )}

              {isBuyer && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void handleReconcileRefund()}
                  >
                    <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
                    Kiểm tra cập nhật hoàn tiền
                  </Button>
                  <Button asChild variant="destructive" size="sm">
                    <Link href={VPAY_ROUTES.APP_DISPUTE_NEW(order.id)}>
                      Mở khiếu nại để yêu cầu hoàn tiền
                    </Link>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {isSeller && (
            <Card>
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="text-base">
                  Bước 2 (Nếu đã gửi hàng): Từ chối hủy &amp; Báo đã bàn giao
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                <form className="space-y-3" onSubmit={(event) => void handleCancellationResponse(event)}>
                  <input type="hidden" name="handover" value="yes" />
                  <div className="space-y-1">
                    <Label htmlFor="cancel-response">
                      Mã vận đơn / thông tin chứng minh đã bàn giao cho đơn vị vận chuyển
                    </Label>
                    <Textarea
                      id="cancel-response"
                      name="content"
                      maxLength={4000}
                      placeholder="Nhập mã vận đơn, thời điểm bàn giao và đơn vị vận chuyển..."
                      required
                    />
                  </div>
                  <Button type="submit" variant="outline" disabled={busy}>
                    Gửi thông báo đã bàn giao
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {order.phase === "Refunded" && (
        <Card className="border-vpay-emerald/35 bg-vpay-emerald/[0.04]">
          <CardHeader className="border-b border-vpay-emerald/20 pb-3">
            <CardTitle className="flex items-center gap-2 text-base text-vpay-emerald-deep">
              <CheckCircle2 className="h-5 w-5 text-vpay-emerald" />
              Hoàn tiền thành công (Refunded)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-4 text-xs">
            <div className="grid gap-3 rounded-xl border border-border bg-surface-lowest p-4 sm:grid-cols-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                  Số tiền đã hoàn
                </div>
                <div className="mt-1">
                  <EscrowAmount
                    amount={
                      order.financial.paidBuyerMinor &&
                      BigInt(order.financial.paidBuyerMinor) > 0n
                        ? order.financial.paidBuyerMinor
                        : getDealPrincipalMinor(order)
                    }
                    asset={getDealAsset(order)}
                    size="sm"
                  />
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                  Ví nhận hoàn tiền (Người mua)
                </div>
                <div className="mt-1 font-mono-tabular font-semibold text-vpay-ink">
                  {order.buyer ? truncateMiddle(order.buyer, 8, 6) : "—"}
                </div>
              </div>
            </div>

            {hasBuyerUnclaimed ? (
              <Alert variant="warning">
                <Wallet className="h-4 w-4" />
                <AlertTitle>Cần ký nhận tiền hoàn về ví (Claim)</AlertTitle>
                <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-3">
                  <span>
                    Hợp đồng đã phân bổ hoàn tiền nhưng chuyển trực tiếp lúc quyết toán chưa thành công. Hãy ký lệnh Claim để rút toàn bộ về ví.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="accent"
                    disabled={busy}
                    onClick={() => void handleBuyerClaimRefund()}
                  >
                    Ký nhận tiền hoàn (Claim)
                  </Button>
                </AlertDescription>
              </Alert>
            ) : (
              <p className="text-vpay-emerald-deep">
                Toàn bộ số {getDealAsset(order)} đã được hợp đồng Soroban hoàn trả trực tiếp về ví người mua trên Stellar Testnet.
              </p>
            )}

            {refundReceipt?.hash && (
              <StellarTxBadge hash={refundReceipt.hash} label="Refund Tx" />
            )}

            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link href={VPAY_ROUTES.APP_FINANCE_RECEIPT(order.id)}>
                  <FileCheck2 className="h-4 w-4" />
                  Xem biên nhận hoàn tiền
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href={VPAY_ROUTES.APP_FINANCE_VERIFY(order.id)}>
                  Xác minh Stellar RPC
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {!canSellerEditOrCancel &&
        !canBuyerLeave &&
        !canBuyerRequestCancel &&
        !(order.phase === "CancelPending" && (isBuyer || isSeller)) &&
        order.phase !== "Refunded" && (
        <Card>
          <CardContent className="space-y-4 p-6 text-sm">
            <div className="flex items-center gap-2 font-semibold text-vpay-ink">
              <ShieldAlert className="h-5 w-5 text-amber-700" />
              Trạng thái hiện tại: {getLiveLabel(order.phase)}
            </div>
            <p className="text-xs leading-relaxed text-vpay-muted">
              {order.phase === "Cancelled"
                ? "Giao dịch đã chấm dứt trước khi khóa tiền trên hợp đồng."
                : isSeller && order.phase === "Funded"
                  ? "Tiền đã khóa trong hợp đồng Soroban. Để hoàn 100% tiền cho người mua, người mua cần bấm Yêu cầu hủy (request_cancel) để bạn xác nhận chưa gửi hàng, hoặc một bên mở khiếu nại để Trọng tài phân xử hoàn tiền."
                  : "Ở giai đoạn hiện tại sau khi đã bàn giao hoặc đang kiểm tra hàng, yêu cầu hoàn tiền được thực hiện thông qua cơ chế Mở khiếu nại / Hoàn trả hàng có Trọng tài phân xử."}
            </p>
            <div className="flex flex-wrap gap-2">
              {order.shipments.length > 0 && (
                <Button asChild variant="outline" size="sm">
                  <Link href={VPAY_ROUTES.APP_TX_TRACKING(order.id)}>
                    Theo dõi vận đơn
                  </Link>
                </Button>
              )}
              <Button asChild variant="outline" size="sm">
                <Link href={VPAY_ROUTES.APP_DISPUTE_NEW(order.id)}>
                  Mở khiếu nại &amp; yêu cầu hoàn tiền
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
