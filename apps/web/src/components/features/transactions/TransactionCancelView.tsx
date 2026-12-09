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
  LogOut,
  ShieldAlert,
  Truck,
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

  async function handleCancellationResponse(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!wallet || !order) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      await escrowService.respondToCancellation(order.id, {
        walletAddress: wallet,
        content: String(fields.get("content") ?? ""),
        handover: fields.get("handover") === "yes",
      });
      form.reset();
      setNotice("Đã ghi nhận phản hồi. VPay đang chờ hãng vận chuyển xác minh.");
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Chưa thể gửi phản hồi.");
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
            Hủy đơn / Sửa điều khoản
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
                  <Label>Chế độ định giá (Circle USDC)</Label>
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
              Yêu cầu hủy sau khi đã ký quỹ (request_cancel)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-4 text-xs">
            <Alert variant="info">
              <Truck className="h-4 w-4" />
              <AlertTitle>
                Cơ chế đối soát trước khi hoàn {getDealAsset(order)}
              </AlertTitle>
              <AlertDescription className="text-xs">
                Sau khi bạn ký lệnh{" "}
                <code className="rounded bg-surface-container px-1 py-0.5 font-mono-tabular text-vpay-ink">
                  request_cancel
                </code>{" "}
                bằng ví Varial, trạng thái chuyển sang{" "}
                <strong>CancelPending</strong>. Nếu người bán chưa bàn giao hàng
                cho đơn vị vận chuyển (
                <code className="rounded bg-surface-container px-1 py-0.5 font-mono-tabular text-vpay-ink">
                  NoHandover
                </code>
                ), hợp đồng sẽ hoàn 100% {getDealAsset(order)} về ví của bạn.
              </AlertDescription>
            </Alert>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => void handleBuyerRequestCancel()}
            >
              <Ban className="h-4 w-4" />
              {busy ? "Đang mở ví Varial..." : "Ký yêu cầu hủy trên Stellar"}
            </Button>
          </CardContent>
        </Card>
      )}

      {isSeller && order.phase === "CancelPending" && (
        <Card>
          <CardHeader><CardTitle className="text-base">Phản hồi yêu cầu hủy</CardTitle></CardHeader>
          <CardContent>
            <form className="space-y-3" onSubmit={(event) => void handleCancellationResponse(event)}>
              <div className="space-y-1">
                <Label htmlFor="cancel-handover">Tình trạng bàn giao</Label>
                <select id="cancel-handover" name="handover" defaultValue="" required className="block w-full rounded-lg border border-input bg-background p-2 text-sm">
                  <option value="" disabled>Chọn tình trạng</option>
                  <option value="no">Chưa bàn giao và đã dừng gửi</option>
                  <option value="yes">Đã bàn giao cho đơn vị vận chuyển</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="cancel-response">Thông tin bổ sung</Label>
                <Textarea id="cancel-response" name="content" maxLength={4000} required />
              </div>
              <Button type="submit" disabled={busy}>Gửi phản hồi</Button>
            </form>
          </CardContent>
        </Card>
      )}

      {!canSellerEditOrCancel && !canBuyerLeave && !canBuyerRequestCancel && (
        <Card>
          <CardContent className="space-y-4 p-6 text-sm">
            <div className="flex items-center gap-2 font-semibold text-vpay-ink">
              <ShieldAlert className="h-5 w-5 text-amber-700" />
              Trạng thái hiện tại: {getLiveLabel(order.phase)}
            </div>
            <p className="text-xs leading-relaxed text-vpay-muted">
              {order.phase === "CancelPending"
                ? "Yêu cầu hủy đã được ghi nhận on-chain. Hệ thống đang xác minh trạng thái bàn giao vận chuyển."
                : order.phase === "Cancelled" || order.phase === "Refunded"
                  ? "Giao dịch đã chấm dứt."
                  : "Ở giai đoạn hiện tại, bạn không thể hủy trực tiếp. Hãy theo dõi vận đơn hoặc mở khiếu nại nếu có vấn đề."}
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
                  Mở khiếu nại
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
