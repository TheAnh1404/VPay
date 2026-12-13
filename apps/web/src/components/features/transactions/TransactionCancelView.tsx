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
import { useToast } from "@/components/ui/toast";
import { useOptionalAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { PayoutSplitSummary } from "@/components/shared/PayoutSplitSummary";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { TechDetails } from "@/components/shared/TechDetails";
import { DurationInput } from "@/components/features/transactions/DurationInput";
import { CopyableAddress } from "@/components/features/transactions/CopyableAddress";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealRoleForAddress,
  getDealVndInfo,
  getLiveLabel,
  parseVndInput,
} from "@/components/features/transactions/transaction-helpers";
import { errorMessage, isNotFoundError } from "@/lib/errors";
import {
  formatBaseUnitsInput,
  formatVndInteger,
  parseAssetToBaseUnits,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { phaseLabel, TERMS } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import type { LiveOrder, PricingMode } from "@/types/vpay";

interface TransactionCancelViewProps {
  txId: string;
}

type PendingCancelAction =
  | "seller_approve_refund"
  | "seller_cancel"
  | "buyer_leave"
  | "buyer_request_cancel"
  | "save_terms"
  | "buyer_claim"
  | null;

export function TransactionCancelView({ txId }: TransactionCancelViewProps) {
  const router = useRouter();
  const session = useOptionalAccount();
  const user = session?.user;
  const { pushToast } = useToast();

  const [order, setOrder] = useState<LiveOrder | null>(null);
  const wallet = walletForDeal(user, order);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [txHash, setTxHash] = useState("");
  const [cancelReasonNote, setCancelReasonNote] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingCancelAction>(null);

  // Editable terms state (seller in AwaitingBuyer | Reserved)
  const [showTermsEditor, setShowTermsEditor] = useState(false);
  const [title, setTitle] = useState("");
  const [editPricingMode, setEditPricingMode] = useState<PricingMode>("USDC_FIXED");
  const [amountInput, setAmountInput] = useState("");
  const [quantityInput, setQuantityInput] = useState("1");
  const [condition, setCondition] = useState("");
  const [description, setDescription] = useState("");
  const [commitments, setCommitments] = useState("");
  const [returnTerms, setReturnTerms] = useState("");
  const [inspectionSec, setInspectionSec] = useState(259200);
  const [shipWindowSec, setShipWindowSec] = useState(172800);
  const [termsErrors, setTermsErrors] = useState<Record<string, string>>({});
  const [pendingTermsPayload, setPendingTermsPayload] = useState<{
    parsedValue: string;
    quantity: number;
    isVndMode: boolean;
  } | null>(null);

  async function executeSellerApproveRefund() {
    if (!wallet || !order) return;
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
      setPendingAction(null);
      if (res.deal.phase === "Refunded" || res.refund?.refunded) {
        const msg = `Đã xác nhận hủy đơn và hoàn 100% ${getDealAsset(res.deal)} về ví người mua thành công.`;
        setNotice(msg);
        pushToast({ title: `${TERMS.REFUND} thành công`, description: msg, tone: "emerald" });
      } else if (res.refund?.error) {
        setActionError(res.refund.error);
      } else {
        const msg = "Đã ghi nhận xác nhận chưa bàn giao. Lệnh hoàn tiền đang được xử lý trên mạng Stellar.";
        setNotice(msg);
        pushToast({ title: "Đã ghi nhận hoàn tiền", description: msg, tone: "emerald" });
      }
      setCancelReasonNote("");
    } catch (cause) {
      setActionError(errorMessage(cause, "Không thể thực hiện xác nhận hoàn tiền."));
      setPendingAction(null);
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
      const msg = handover
        ? "Đã ghi nhận thông báo đã bàn giao hàng. Nếu người mua không đồng ý, vụ việc có thể chuyển sang khiếu nại."
        : res.refund?.refunded
          ? `Đã xác nhận hủy và hoàn 100% ${getDealAsset(order)} về ví người mua.`
          : "Đã ghi nhận xác nhận chưa bàn giao và xếp lịch hoàn tiền.";
      setNotice(msg);
      pushToast({ title: "Đã gửi phản hồi", description: msg, tone: "emerald" });
    } catch (cause) {
      setActionError(errorMessage(cause, "Chưa thể gửi phản hồi."));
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
      const msg =
        refreshed.phase === "Refunded"
          ? `Đã xác nhận hoàn 100% ${getDealAsset(refreshed)} về ví người mua.`
          : "Đã đồng bộ trạng thái mới nhất.";
      setNotice(msg);
      pushToast({ title: "Đã đồng bộ trạng thái", description: msg, tone: "emerald" });
    } catch (cause) {
      setActionError(errorMessage(cause, "Không thể đối soát trạng thái hoàn tiền."));
    } finally {
      setBusy(false);
    }
  }

  async function executeBuyerClaimRefund() {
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
      setPendingAction(null);
      const msg = `Đã ${TERMS.CLAIM.toLowerCase()} tiền hoàn ${getDealAsset(refreshed)} về ví thành công.`;
      setNotice(msg);
      pushToast({ title: `${TERMS.CLAIM} thành công`, description: msg, tone: "emerald" });
    } catch (cause) {
      setActionError(errorMessage(cause, "Chưa hoàn tất lệnh nhận tiền hoàn."));
      setPendingAction(null);
    } finally {
      setBusy(false);
    }
  }

  const loadDeal = useCallback(async () => {
    setError(null);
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
      setQuantityInput(String(data.terms.quantity));
      setCondition(data.terms.condition || "");
      setDescription(data.terms.description || "");
      setCommitments(data.terms.commitments);
      setReturnTerms(data.terms.returnTerms);
      setInspectionSec(data.terms.inspection);
      setShipWindowSec(data.terms.ship_window);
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

  const executeSellerCancel = async () => {
    if (!order) return;
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      await escrowService.cancelDeal(order.id, wallet);
      setPendingAction(null);
      await loadDeal();
      const msg = "Giao dịch đã được hủy thành công.";
      setNotice(msg);
      pushToast({ title: "Đã hủy giao dịch", description: msg, tone: "emerald" });
    } catch (err) {
      setActionError(errorMessage(err, "Không thể hủy giao dịch."));
      setPendingAction(null);
    } finally {
      setBusy(false);
    }
  };

  const executeBuyerLeave = async () => {
    if (!order) return;
    setBusy(true);
    setActionError("");
    try {
      await escrowService.leaveDeal(order.id, wallet);
      setPendingAction(null);
      pushToast({ title: "Đã rời giao dịch", tone: "emerald" });
      router.replace(VPAY_ROUTES.APP_TRANSACTIONS());
    } catch (err) {
      setActionError(errorMessage(err, "Không thể rời giao dịch."));
      setPendingAction(null);
      setBusy(false);
    }
  };

  const executeBuyerRequestCancel = async () => {
    if (!order || !wallet) return;
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      const res = await escrowService.invokeAction(order.id, wallet, {
        action: "request_cancel",
      });
      setTxHash(res.hash);
      setPendingAction(null);
      await loadDeal();
      const msg = "Đã gửi yêu cầu hủy đơn. Trạng thái chuyển sang Chờ xác minh hủy.";
      setNotice(msg);
      pushToast({ title: "Đã gửi yêu cầu hủy", description: msg, tone: "emerald" });
    } catch (err) {
      setActionError(errorMessage(err, "Không thể ký yêu cầu hủy."));
      setPendingAction(null);
    } finally {
      setBusy(false);
    }
  };

  const validateTermsForm = () => {
    if (!order) return null;
    const errs: Record<string, string> = {};
    if (!title.trim()) errs.title = "Vui lòng nhập tên hàng hóa.";
    const assetCode = getDealAsset(order);
    const isVndMode = editPricingMode === "VND_QUOTED";
    let parsedValue = "0";
    try {
      if (isVndMode) {
        parsedValue = parseVndInput(amountInput);
      } else {
        parsedValue = parseAssetToBaseUnits(amountInput, assetCode);
        if (BigInt(parsedValue) <= 0n) {
          throw new Error(`Giá trị phải lớn hơn 0 ${assetCode}.`);
        }
      }
    } catch (err) {
      errs.amount = errorMessage(err, `Số ${isVndMode ? "VND" : assetCode} không hợp lệ.`);
    }
    const qtyTrim = quantityInput.trim();
    const qtyNum = Number(qtyTrim);
    if (!qtyTrim || !Number.isInteger(qtyNum) || qtyNum < 1) {
      errs.quantity = "Số lượng phải là số nguyên lớn hơn hoặc bằng 1.";
    }
    if (!condition.trim()) errs.condition = "Vui lòng nhập tình trạng sản phẩm.";
    if (!description.trim()) errs.description = "Vui lòng nhập mô tả hàng hóa.";
    if (!commitments.trim()) errs.commitments = "Vui lòng nhập cam kết người bán.";
    if (!returnTerms.trim()) errs.returnTerms = "Vui lòng nhập điều kiện trả hàng.";
    if (inspectionSec < 3600) errs.inspection = "Thời gian hậu kiểm tối thiểu là 1 giờ.";
    if (shipWindowSec < 3600) errs.shipWindow = "Hạn gửi hàng tối thiểu là 1 giờ.";

    setTermsErrors(errs);
    if (Object.keys(errs).length > 0) return null;
    return { parsedValue, quantity: qtyNum, isVndMode };
  };

  const handleSaveTerms = (e: React.FormEvent) => {
    e.preventDefault();
    setActionError("");
    setNotice("");
    const payload = validateTermsForm();
    if (!payload) return;
    setPendingTermsPayload(payload);
    setPendingAction("save_terms");
  };

  const executeSaveTerms = async () => {
    if (!order || !pendingTermsPayload) return;
    const assetCode = getDealAsset(order);
    const { parsedValue, quantity, isVndMode } = pendingTermsPayload;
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
      setPendingAction(null);
      setPendingTermsPayload(null);
      setShowTermsEditor(false);
      await loadDeal();
      const msg = "Đã phát hành phiên bản điều khoản mới. Hãy chia sẻ lại lời mời nếu cần.";
      setNotice(msg);
      pushToast({ title: "Đã cập nhật điều khoản", description: msg, tone: "emerald" });
    } catch (err) {
      setActionError(errorMessage(err, "Không thể cập nhật điều khoản."));
      setPendingAction(null);
    } finally {
      setBusy(false);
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
        title="Không thể tải thông tin giao dịch"
        description={errorMessage(error, "Đã xảy ra lỗi khi tải trang hủy giao dịch.")}
        onAction={() => {
          setLoading(true);
          void loadDeal();
        }}
        secondaryActionLabel="Về danh sách giao dịch"
        secondaryActionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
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

        <Button asChild size="sm" variant="outline" className="min-h-9">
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
            <h2 className="text-xl font-bold text-vpay-ink">
              {order.terms.title}
            </h2>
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
                onClick={() => setPendingAction("seller_cancel")}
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
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setTermsErrors((p) => ({ ...p, title: "" }));
                  }}
                  aria-invalid={Boolean(termsErrors.title)}
                />
                {termsErrors.title && (
                  <p role="alert" className="text-xs font-medium text-vpay-danger">{termsErrors.title}</p>
                )}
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
                        aria-pressed={editPricingMode === opt.mode}
                        onClick={() => {
                          setEditPricingMode(opt.mode);
                          setAmountInput("");
                          setTermsErrors((p) => ({ ...p, amount: "" }));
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
                    onChange={(e) => {
                      setAmountInput(e.target.value);
                      setTermsErrors((p) => ({ ...p, amount: "" }));
                    }}
                    onBlur={() => {
                      if (!amountInput.trim()) return;
                      try {
                        if (editPricingMode === "VND_QUOTED") {
                          parseVndInput(amountInput);
                        } else {
                          const v = parseAssetToBaseUnits(amountInput, getDealAsset(order));
                          if (BigInt(v) <= 0n) throw new Error("Giá trị phải lớn hơn 0.");
                        }
                      } catch (err) {
                        setTermsErrors((p) => ({
                          ...p,
                          amount: errorMessage(err, "Giá trị không hợp lệ."),
                        }));
                      }
                    }}
                    aria-invalid={Boolean(termsErrors.amount)}
                    className="font-mono-tabular"
                  />
                  {editPricingMode === "VND_QUOTED" && (() => {
                    try {
                      const clean = parseVndInput(amountInput);
                      return (
                        <p className="font-mono-tabular text-[11px] font-semibold text-vpay-emerald-deep">
                          Hiển thị: {formatVndInteger(clean)}
                        </p>
                      );
                    } catch {
                      return null;
                    }
                  })()}
                  {termsErrors.amount && (
                    <p role="alert" className="text-xs font-medium text-vpay-danger">{termsErrors.amount}</p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-qty">Số lượng</Label>
                  <Input
                    id="edit-qty"
                    inputMode="numeric"
                    value={quantityInput}
                    onChange={(e) => {
                      setQuantityInput(e.target.value);
                      setTermsErrors((p) => ({ ...p, quantity: "" }));
                    }}
                    onBlur={() => {
                      const n = Number(quantityInput.trim());
                      if (!quantityInput.trim() || !Number.isInteger(n) || n < 1) {
                        setTermsErrors((p) => ({
                          ...p,
                          quantity: "Số lượng phải là số nguyên lớn hơn hoặc bằng 1.",
                        }));
                      }
                    }}
                    aria-invalid={Boolean(termsErrors.quantity)}
                    className="font-mono-tabular"
                  />
                  {termsErrors.quantity && (
                    <p role="alert" className="text-xs font-medium text-vpay-danger">{termsErrors.quantity}</p>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-condition">Tình trạng</Label>
                <Input
                  id="edit-condition"
                  value={condition}
                  onChange={(e) => {
                    setCondition(e.target.value);
                    setTermsErrors((p) => ({ ...p, condition: "" }));
                  }}
                  aria-invalid={Boolean(termsErrors.condition)}
                />
                {termsErrors.condition && (
                  <p role="alert" className="text-xs font-medium text-vpay-danger">{termsErrors.condition}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-desc">Mô tả</Label>
                <Textarea
                  id="edit-desc"
                  rows={3}
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    setTermsErrors((p) => ({ ...p, description: "" }));
                  }}
                  aria-invalid={Boolean(termsErrors.description)}
                />
                {termsErrors.description && (
                  <p role="alert" className="text-xs font-medium text-vpay-danger">{termsErrors.description}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-commit">Cam kết</Label>
                <Textarea
                  id="edit-commit"
                  rows={2}
                  value={commitments}
                  onChange={(e) => {
                    setCommitments(e.target.value);
                    setTermsErrors((p) => ({ ...p, commitments: "" }));
                  }}
                  aria-invalid={Boolean(termsErrors.commitments)}
                />
                {termsErrors.commitments && (
                  <p role="alert" className="text-xs font-medium text-vpay-danger">{termsErrors.commitments}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-return">Điều kiện trả hàng</Label>
                <Textarea
                  id="edit-return"
                  rows={2}
                  value={returnTerms}
                  onChange={(e) => {
                    setReturnTerms(e.target.value);
                    setTermsErrors((p) => ({ ...p, returnTerms: "" }));
                  }}
                  aria-invalid={Boolean(termsErrors.returnTerms)}
                />
                {termsErrors.returnTerms && (
                  <p role="alert" className="text-xs font-medium text-vpay-danger">{termsErrors.returnTerms}</p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <DurationInput
                  id="edit-inspect"
                  label={TERMS.INSPECTION}
                  seconds={inspectionSec}
                  onSecondsChange={(sec) => {
                    setInspectionSec(sec);
                    setTermsErrors((p) => ({ ...p, inspection: "" }));
                  }}
                  error={termsErrors.inspection}
                  onBlurValidate={() => {
                    if (inspectionSec < 3600) {
                      setTermsErrors((p) => ({ ...p, inspection: "Thời gian hậu kiểm tối thiểu là 1 giờ." }));
                    }
                  }}
                />
                <DurationInput
                  id="edit-ship"
                  label="Hạn gửi hàng"
                  seconds={shipWindowSec}
                  onSecondsChange={(sec) => {
                    setShipWindowSec(sec);
                    setTermsErrors((p) => ({ ...p, shipWindow: "" }));
                  }}
                  error={termsErrors.shipWindow}
                  onBlurValidate={() => {
                    if (shipWindowSec < 3600) {
                      setTermsErrors((p) => ({ ...p, shipWindow: "Hạn gửi hàng tối thiểu là 1 giờ." }));
                    }
                  }}
                />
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
              Rời khỏi lượt giữ chỗ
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
              onClick={() => setPendingAction("buyer_leave")}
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
              Yêu cầu hủy đơn &amp; {TERMS.REFUND} 100% {getDealAsset(order)}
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
                    vndAmount={getDealVndInfo(order).vndAmount}
                    vndLabelMode={getDealVndInfo(order).mode}
                    size="sm"
                  />
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                  Ví nhận hoàn tiền (Người mua)
                </div>
                <div className="mt-1">
                  {order.buyer ? <CopyableAddress address={order.buyer} head={8} tail={6} /> : "—"}
                </div>
              </div>
            </div>

            <Alert variant="info">
              <Truck className="h-4 w-4" />
              <AlertTitle>
                Quy trình hoàn tiền tự động 2 bước
              </AlertTitle>
              <AlertDescription className="mt-1 space-y-1 text-xs">
                <p>
                  1. Bạn ký yêu cầu hủy trên {TERMS.VARIAL_WALLET} → đơn chuyển sang{" "}
                  <strong>Chờ xác minh hủy</strong>.
                </p>
                <p>
                  2. Khi người bán xác nhận chưa gửi hàng (hoặc đơn vị vận chuyển xác nhận chưa bàn giao), hệ thống tự động{" "}
                  <strong>{TERMS.REFUND.toLowerCase()}</strong> 100% {getDealAsset(order)} về ví của bạn.
                </p>
              </AlertDescription>
            </Alert>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => setPendingAction("buyer_request_cancel")}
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
                Đơn đang chờ xác nhận hoàn tiền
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
                      vndAmount={getDealVndInfo(order).vndAmount}
                      vndLabelMode={getDealVndInfo(order).mode}
                      size="sm"
                    />
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                    Ví nhận hoàn tiền
                  </div>
                  <div className="mt-1">
                    {order.buyer ? <CopyableAddress address={order.buyer} head={8} tail={6} /> : "—"}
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
                    đây để hoàn trả 100% {getDealAsset(order)} về ví người mua ngay lập tức.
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
                    onClick={() => setPendingAction("seller_approve_refund")}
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
                  <Button asChild variant="destructive" size="sm" className="min-h-9">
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
              {TERMS.REFUND} thành công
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
                <AlertTitle>Cần {TERMS.CLAIM.toLowerCase()} tiền hoàn về ví</AlertTitle>
                <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-3">
                  <span>
                    Hợp đồng đã phân bổ hoàn tiền nhưng chuyển trực tiếp chưa thành công. Hãy xác nhận để rút toàn bộ về ví của bạn.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="accent"
                    className="min-h-9"
                    disabled={busy}
                    onClick={() => setPendingAction("buyer_claim")}
                  >
                    {TERMS.CLAIM} hoàn về ví
                  </Button>
                </AlertDescription>
              </Alert>
            ) : (
              <p className="text-vpay-emerald-deep">
                Toàn bộ số {getDealAsset(order)} đã được hợp đồng ký quỹ hoàn trả trực tiếp về ví người mua trên Stellar Testnet.
              </p>
            )}

            {refundReceipt?.hash && (
              <StellarTxBadge hash={refundReceipt.hash} label="Refund Tx" />
            )}

            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm" className="min-h-9">
                <Link href={VPAY_ROUTES.APP_FINANCE_RECEIPT(order.id)}>
                  <FileCheck2 className="h-4 w-4" />
                  Xem biên nhận hoàn tiền
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="min-h-9">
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
                ? "Giao dịch đã chấm dứt trước khi khóa tiền ký quỹ."
                : isSeller && order.phase === "Funded"
                  ? "Tiền đã khóa trong ký quỹ. Để hoàn 100% tiền cho người mua, người mua cần gửi yêu cầu hủy để bạn xác nhận chưa gửi hàng, hoặc một bên mở khiếu nại để Trọng tài viên phân xử."
                  : "Ở giai đoạn hiện tại sau khi đã bàn giao hoặc đang kiểm tra hàng, yêu cầu hoàn tiền được thực hiện thông qua cơ chế Mở khiếu nại có Trọng tài viên phân xử."}
            </p>
            <TechDetails summary="Chi tiết kỹ thuật trạng thái hợp đồng">
              <p>Mã pha hệ thống: <code className="font-mono-tabular">{order.phase}</code> ({phaseLabel(order.phase)}).</p>
            </TechDetails>
            <div className="flex flex-wrap gap-2">
              {order.shipments.length > 0 && (
                <Button asChild variant="outline" size="sm" className="min-h-9">
                  <Link href={VPAY_ROUTES.APP_TX_TRACKING(order.id)}>
                    Theo dõi vận đơn
                  </Link>
                </Button>
              )}
              <Button asChild variant="outline" size="sm" className="min-h-9">
                <Link href={VPAY_ROUTES.APP_DISPUTE_NEW(order.id)}>
                  Mở {TERMS.DISPUTE.toLowerCase()} &amp; yêu cầu hoàn tiền
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <ConfirmActionDialog
        open={pendingAction === "seller_approve_refund"}
        onOpenChange={(open) => !open && setPendingAction(null)}
        tone="financial"
        title={`Xác nhận chưa gửi hàng & ${TERMS.REFUND} 100%`}
        description="Hệ thống sẽ hoàn trả toàn bộ khoản ký quỹ về ví người mua ngay lập tức."
        confirmLabel={`Xác nhận ${TERMS.REFUND.toLowerCase()} 100%`}
        busy={busy}
        acknowledgeLabel="Tôi xác nhận chưa bàn giao kiện hàng cho đơn vị vận chuyển và đồng ý hoàn 100% về ví người mua."
        onConfirm={executeSellerApproveRefund}
      >
        <PayoutSplitSummary
          asset={getDealAsset(order)}
          totalBaseUnits={order.financial.lockedMinor || getDealPrincipalMinor(order)}
          buyerBaseUnits={order.financial.lockedMinor || getDealPrincipalMinor(order)}
          vndTotal={getDealVndInfo(order).mode === "locked" ? getDealVndInfo(order).vndAmount : null}
          fxRateNum={order.activeQuote?.fxRateNum ?? order.indicativeFx?.fxRateNum}
          fxRateDen={order.activeQuote?.fxRateDen ?? order.indicativeFx?.fxRateDen}
        />
      </ConfirmActionDialog>

      <ConfirmActionDialog
        open={pendingAction === "buyer_request_cancel"}
        onOpenChange={(open) => !open && setPendingAction(null)}
        tone="financial"
        title="Ký yêu cầu hủy đơn & hoàn tiền"
        description={`Mở ${TERMS.VARIAL_WALLET} để gửi yêu cầu hủy. Nếu người bán chưa bàn giao hàng, toàn bộ tiền ký quỹ sẽ được hoàn về ví của bạn.`}
        confirmLabel="Ký yêu cầu hủy"
        busy={busy}
        onConfirm={executeBuyerRequestCancel}
      >
        <PayoutSplitSummary
          asset={getDealAsset(order)}
          totalBaseUnits={order.financial.lockedMinor || getDealPrincipalMinor(order)}
          buyerBaseUnits={order.financial.lockedMinor || getDealPrincipalMinor(order)}
          vndTotal={getDealVndInfo(order).mode === "locked" ? getDealVndInfo(order).vndAmount : null}
          fxRateNum={order.activeQuote?.fxRateNum ?? order.indicativeFx?.fxRateNum}
          fxRateDen={order.activeQuote?.fxRateDen ?? order.indicativeFx?.fxRateDen}
        />
      </ConfirmActionDialog>

      <ConfirmActionDialog
        open={pendingAction === "buyer_claim"}
        onOpenChange={(open) => !open && setPendingAction(null)}
        tone="financial"
        title={`Xác nhận ${TERMS.CLAIM.toLowerCase()} hoàn về ví`}
        description={`Mở ${TERMS.VARIAL_WALLET} để rút toàn bộ khoản tiền hoàn đang chờ trên hợp đồng về ví của bạn.`}
        confirmLabel={`Ký ${TERMS.CLAIM.toLowerCase()}`}
        busy={busy}
        onConfirm={executeBuyerClaimRefund}
      >
        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-vpay-muted">Số tiền nhận</span>
            <EscrowAmount
              amount={order.financial.buyerUnclaimedMinor ?? getDealPrincipalMinor(order)}
              asset={getDealAsset(order)}
              vndAmount={getDealVndInfo(order).vndAmount}
              vndLabelMode={getDealVndInfo(order).mode}
              size="sm"
              className="items-end"
            />
          </div>
          {order.buyer && (
            <div className="flex items-center justify-between">
              <span className="text-vpay-muted">Ví nhận</span>
              <span className="font-mono-tabular font-semibold text-vpay-ink">
                {truncateMiddle(order.buyer, 8, 6)}
              </span>
            </div>
          )}
        </div>
      </ConfirmActionDialog>

      <ConfirmActionDialog
        open={pendingAction === "seller_cancel"}
        onOpenChange={(open) => !open && setPendingAction(null)}
        tone="destructive"
        title="Xác nhận hủy vĩnh viễn giao dịch"
        description="Giao dịch đang ở giai đoạn trước ký quỹ và sẽ bị đóng vĩnh viễn sau khi hủy. Liên kết mời sẽ không còn hiệu lực."
        confirmLabel="Xác nhận hủy giao dịch"
        busy={busy}
        onConfirm={executeSellerCancel}
      >
        <div className="flex items-center justify-between text-xs">
          <span className="text-vpay-muted">{order.terms.title}</span>
          <EscrowAmount
            amount={getDealPrincipalMinor(order)}
            asset={getDealAsset(order)}
            vndAmount={getDealVndInfo(order).vndAmount}
            vndLabelMode={getDealVndInfo(order).mode}
            size="sm"
            className="items-end"
          />
        </div>
      </ConfirmActionDialog>

      <ConfirmActionDialog
        open={pendingAction === "buyer_leave"}
        onOpenChange={(open) => !open && setPendingAction(null)}
        tone="destructive"
        title="Rời khỏi lượt giữ chỗ giao dịch"
        description="Lượt giữ chỗ hiện tại của bạn sẽ được giải phóng và giao dịch quay về trạng thái Chờ người mua."
        confirmLabel="Xác nhận rời giao dịch"
        busy={busy}
        onConfirm={executeBuyerLeave}
      />

      <ConfirmActionDialog
        open={pendingAction === "save_terms"}
        onOpenChange={(open) => {
          if (!open) {
            setPendingAction(null);
            setPendingTermsPayload(null);
          }
        }}
        tone="default"
        title={`Lưu điều khoản phiên bản v${order.version + 1}`}
        description="Giao dịch sẽ chuyển về trạng thái Chờ người mua và hủy lượt giữ chỗ hiện tại (nếu có). Người mua cần xem và chấp nhận lại phiên bản điều khoản mới."
        confirmLabel="Phát hành điều khoản mới"
        busy={busy}
        onConfirm={executeSaveTerms}
      />
    </div>
  );
}
