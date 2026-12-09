"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  FileText,
  Lock,
  Package,
  QrCode,
  ReceiptText,
  RefreshCw,
  Scale,
  Share2,
  ShieldCheck,
  Truck,
  Upload,
  Wallet,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { useOptionalAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import { SharedTransactionTimeline } from "@/components/shared/SharedTransactionTimeline";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  canUserOpenDispute,
  canUserUploadEvidence,
  formatActivitySummary,
  getDealActiveDeadline,
  getDealAsset,
  getDealNextStepMessage,
  getDealPrincipalMinor,
  getDealRoleForAddress,
  getDealVndInfo,
  getLiveLabel,
  isDisputeEscrowPhase,
  isFinalEscrowPhase,
  isUnfundedEscrowPhase,
  shortenAddress,
} from "@/components/features/transactions/transaction-helpers";
import {
  formatDurationVi,
  formatUnixTimestampVi,
  formatVndInteger,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { stellarService } from "@/services/stellar.service";
import type { LiveOrder } from "@/types/vpay";

interface TransactionDetailViewProps {
  txId: string;
}

export function TransactionDetailView({ txId }: TransactionDetailViewProps) {
  const session = useOptionalAccount();
  const user = session?.user;

  const [order, setOrder] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reconciling, setReconciling] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [actionNotice, setActionNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [nowUnix, setNowUnix] = useState(() => Math.floor(Date.now() / 1000));

  const loadDeal = useCallback(async () => {
    setError("");
    try {
      const data = await escrowService.getDeal(txId);
      setOrder(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể tải chi tiết giao dịch."
      );
    } finally {
      setLoading(false);
    }
  }, [txId]);

  useEffect(() => {
    setLoading(true);
    void loadDeal();
  }, [loadDeal]);

  useEffect(() => {
    if (!order || isFinalEscrowPhase(order.phase)) return;
    const timer = window.setInterval(() => {
      setNowUnix(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [order]);

  const handleReconcile = async () => {
    if (!order) return;
    setReconciling(true);
    setActionError("");
    setActionNotice("");
    try {
      const updated = await escrowService.reconcileDeal(order.id, walletForDeal(user, order));
      setOrder(updated);
      setActionNotice("Đã đối soát trạng thái mới nhất từ sổ cái Stellar Testnet.");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Đối soát Stellar thất bại."
      );
    } finally {
      setReconciling(false);
    }
  };

  const handleEvidenceUpload = async (file: File, purpose?: "product") => {
    if (!order) return;
    setActionError("");
    setActionNotice("");
    if (file.size > 5 * 1024 * 1024) {
      setActionError("Tệp chứng cứ vượt quá giới hạn 5 MiB.");
      return;
    }
    setUploading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          resolve(String(reader.result || "").split(",")[1] || "");
        reader.onerror = () => reject(new Error("Không đọc được tệp."));
        reader.readAsDataURL(file);
      });
      await escrowService.uploadEvidence(order.id, {
        name: file.name,
        type: file.type,
        base64,
        purpose,
      });
      await loadDeal();
      setActionNotice(`Đã tải lên chứng cứ "${file.name}" kèm mã băm SHA-256.`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Không thể tải lên chứng cứ."
      );
    } finally {
      setUploading(false);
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
        description={
          error ||
          "Mã giao dịch không tồn tại hoặc ví hiện tại không thuộc các bên tham gia."
        }
        actionLabel="Về danh sách giao dịch"
        actionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
      />
    );
  }

  const role = getDealRoleForAddress(order, walletForDeal(user, order));
  const isBuyer = role === "BUYER";
  const isSeller = role === "SELLER";
  const unfunded = isUnfundedEscrowPhase(order.phase);
  const deadline = getDealActiveDeadline(order);
  const countdown =
    deadline > 0 && !isFinalEscrowPhase(order.phase)
      ? getUnixCountdownParts(deadline)
      : null;
  const contractId = order.contract || stellarService.getContractAddress();
  const canDispute = canUserOpenDispute(order, walletForDeal(user, order), nowUnix);
  const canUpload = canUserUploadEvidence(order, walletForDeal(user, order));
  const canCancelRoute =
    (isSeller && ["AwaitingBuyer", "Reserved"].includes(order.phase)) ||
    (isBuyer && ["Reserved", "Funded"].includes(order.phase)) ||
    ((isBuyer || isSeller) && order.phase === "CancelPending");

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-vpay-muted">
          <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
            Tổng quan
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link
            href={VPAY_ROUTES.APP_TRANSACTIONS()}
            className="hover:text-vpay-ink"
          >
            Giao dịch
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-mono-tabular font-semibold text-vpay-ink">
            #{truncateMiddle(order.id, 8, 5)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={reconciling}
            onClick={() => void handleReconcile()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${reconciling ? "animate-spin" : ""}`}
            />
            {reconciling ? "Đang đối soát..." : "Đối soát Stellar"}
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={VPAY_ROUTES.APP_FINANCE_DETAIL(order.id)}>
              <ReceiptText className="h-3.5 w-3.5" />
              Sổ cái &amp; Biên nhận
            </Link>
          </Button>
        </div>
      </div>

      {/* Unfunded Safety Alert */}
      {unfunded && (
        <Alert variant="warning">
          <AlertTriangle className="h-5 w-5" />
          <AlertTitle className="font-bold">
            Chưa khóa {getDealAsset(order)} trên hợp đồng Soroban — Không gửi hàng ở giai đoạn này
          </AlertTitle>
          <AlertDescription className="mt-1 text-xs leading-relaxed">
            {getDealNextStepMessage(order, walletForDeal(user, order))}
          </AlertDescription>
        </Alert>
      )}

      {/* Refund / Cancel Pending Highlight Banners */}
      {order.phase === "CancelPending" && (isBuyer || isSeller) && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>
            {isSeller
              ? "Người mua đã yêu cầu hủy đơn & hoàn 100% tiền"
              : "Đang chờ xác nhận hoàn tiền (CancelPending)"}
          </AlertTitle>
          <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span>
              {isSeller
                ? "Nếu bạn chưa bàn giao cho đơn vị vận chuyển, hãy bấm Xác nhận hoàn tiền để hợp đồng Soroban trả 100% tiền về ví người mua ngay."
                : "Khi người bán xác nhận chưa gửi hàng (hoặc hãng vận chuyển xác nhận chưa bàn giao), hợp đồng sẽ tự động hoàn 100% tiền về ví của bạn."}
            </span>
            <Button asChild size="sm" variant="accent">
              <Link href={VPAY_ROUTES.APP_TX_CANCEL(order.id)}>
                {isSeller ? "Xác nhận hoàn tiền" : "Theo dõi hoàn tiền"}
              </Link>
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {order.phase === "Refunded" && (
        <Alert variant="emerald">
          <CheckCircle2 className="h-4 w-4" />
          <AlertTitle>
            Đã hoàn 100% {getDealAsset(order)} về ví người mua (Refunded)
          </AlertTitle>
          <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span>
              {BigInt(order.financial.buyerUnclaimedMinor ?? "0") > 0n
                ? "Khoản tiền hoàn đang chờ người mua ký nhận (Claim) trên hợp đồng Soroban."
                : `Hợp đồng Soroban đã hoàn trả toàn bộ khoản ký quỹ về ví người mua${order.buyer ? ` (${truncateMiddle(order.buyer, 6, 4)})` : ""}.`}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline">
                <Link href={VPAY_ROUTES.APP_FINANCE_RECEIPT(order.id)}>
                  Xem biên nhận hoàn tiền
                </Link>
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {/* Unclaimed Pull Payout Banner */}
      {((isBuyer && BigInt(order.financial.buyerUnclaimedMinor ?? "0") > 0n) ||
        (isSeller && BigInt(order.financial.sellerUnclaimedMinor ?? "0") > 0n)) && (
        <Alert variant="emerald">
          <Wallet className="h-5 w-5" />
          <AlertTitle className="font-bold">
            Bạn có khoản {getDealAsset(order)} đang chờ ký nhận từ hợp đồng Soroban
          </AlertTitle>
          <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span>
              Do giới hạn chuyển trực tiếp hoặc trustline tại thời điểm quyết toán, khoản tiền được giữ an toàn trên hợp đồng để bạn ký nhận (claim).
            </span>
            <Button asChild size="sm" variant="accent">
              <Link href={VPAY_ROUTES.APP_FINANCE_DETAIL(order.id)}>
                Ký nhận tiền ngay
              </Link>
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {actionNotice && (
        <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
          <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
          <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
            {actionNotice}
          </AlertDescription>
        </Alert>
      )}

      {actionError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs">{actionError}</AlertDescription>
        </Alert>
      )}

      {/* Header Card + Focused Sub-route CTAs */}
      <Card>
        <CardContent className="flex flex-col justify-between gap-4 p-5 sm:p-6 lg:flex-row lg:items-center">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-tabular text-sm font-bold text-vpay-muted">
                #{truncateMiddle(order.id, 8, 5)}
              </span>
              <StatusBadge status={order.phase} />
              <Badge variant="outline">
                {isSeller
                  ? "Bạn là Người bán"
                  : isBuyer
                    ? "Bạn là Người mua"
                    : "Thành viên xem"}
              </Badge>
              <Badge variant="secondary" className="font-mono-tabular">
                v{order.version} • rev {order.revision}
              </Badge>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-vpay-ink sm:text-2xl">
              {order.terms.title}
            </h1>
            <p className="text-xs text-vpay-muted">
              {getDealNextStepMessage(order, walletForDeal(user, order))}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSeller &&
              ["AwaitingBuyer", "Reserved"].includes(order.phase) && (
                <Button asChild variant="accent">
                  <Link href={VPAY_ROUTES.APP_TX_INVITE(order.id)}>
                    <Share2 className="h-4 w-4" />
                    Lời mời &amp; QR
                  </Link>
                </Button>
              )}

            {isBuyer &&
              ["Reserved", "Processing"].includes(order.phase) &&
              order.reserved_until > nowUnix && (
                <Button asChild variant="accent">
                  <Link href={VPAY_ROUTES.CHECKOUT(order.id)}>
                    <QrCode className="h-4 w-4" />
                    Ký nạp {getDealAsset(order)}
                  </Link>
                </Button>
              )}

            {isSeller &&
              order.phase === "Funded" &&
              !order.shipments.some((s) => s.leg === "outbound") && (
                <Button asChild variant="accent">
                  <Link href={VPAY_ROUTES.APP_SELLER_SHIPMENT(order.id)}>
                    <Package className="h-4 w-4" />
                    Khai báo vận đơn
                  </Link>
                </Button>
              )}

            {order.shipments.length > 0 && (
              <Button asChild variant="outline">
                <Link href={VPAY_ROUTES.APP_TX_TRACKING(order.id)}>
                  <Truck className="h-4 w-4" />
                  Theo dõi vận đơn
                </Link>
              </Button>
            )}

            {(order.phase === "Inspecting" ||
              order.phase === "ReturnInspect") && (
              <Button asChild variant="accent">
                <Link href={VPAY_ROUTES.APP_INSPECTION(order.id)}>
                  <ShieldCheck className="h-4 w-4" />
                  {order.phase === "ReturnInspect"
                    ? "Kiểm tra hàng hoàn"
                    : "Hậu kiểm & Giải ngân"}
                </Link>
              </Button>
            )}

            {isDisputeEscrowPhase(order.phase) && (
              <Button asChild variant="destructive">
                <Link href={VPAY_ROUTES.APP_DISPUTE_DETAIL(order.id)}>
                  <Scale className="h-4 w-4" />
                  Phòng tranh chấp
                </Link>
              </Button>
            )}

            {canDispute && (
              <Button asChild variant="outline" className="text-vpay-danger">
                <Link href={VPAY_ROUTES.APP_DISPUTE_NEW(order.id)}>
                  <AlertTriangle className="h-4 w-4" />
                  Mở khiếu nại
                </Link>
              </Button>
            )}

            {canCancelRoute && (
              <Button asChild variant="outline" className="text-vpay-danger">
                <Link href={VPAY_ROUTES.APP_TX_CANCEL(order.id)}>
                  <Ban className="h-4 w-4" />
                  {order.phase === "CancelPending"
                    ? isSeller
                      ? "Xác nhận hủy & hoàn tiền"
                      : "Theo dõi hủy & hoàn tiền"
                    : order.phase === "Funded"
                      ? "Yêu cầu hủy & hoàn tiền"
                      : isSeller
                        ? "Hủy / Sửa điều khoản"
                        : "Rời giao dịch"}
                </Link>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Main Grid */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {/* Shared Soroban Lifecycle Map */}
          <SharedTransactionTimeline
            currentStatus={order.phase}
            txCode={truncateMiddle(order.id, 6, 4)}
            stellarContractId={contractId}
            defaultView="normal"
            compact
          />

          {/* Terms & Commitments */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <FileText className="h-4 w-4 text-vpay-emerald" />
                Điều khoản &amp; Cam kết hợp đồng (v{order.version})
              </CardTitle>
              <span className="font-mono-tabular text-[11px] text-vpay-muted">
                Hash: {truncateMiddle(order.hash, 8, 6)}
              </span>
            </CardHeader>
            <CardContent className="space-y-4 pt-5 text-sm">
              {order.terms.description && (
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                    Mô tả hàng hóa
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-vpay-ink">
                    {order.terms.description}
                  </p>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-vpay-emerald/25 bg-vpay-emerald/[0.04] p-4">
                  <div className="text-xs font-bold uppercase tracking-wider text-vpay-emerald-deep">
                    Cam kết người bán
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-vpay-ink">
                    {order.terms.commitments}
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-surface-low p-4">
                  <div className="text-xs font-bold uppercase tracking-wider text-vpay-muted">
                    Điều kiện hoàn trả
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-vpay-ink">
                    {order.terms.returnTerms}
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                <div className="rounded-lg bg-surface-low p-3">
                  <div className="text-[11px] text-vpay-muted">Số lượng</div>
                  <div className="mt-0.5 font-mono-tabular text-sm font-bold text-vpay-ink">
                    {order.terms.quantity}
                  </div>
                </div>
                <div className="rounded-lg bg-surface-low p-3">
                  <div className="text-[11px] text-vpay-muted">Hậu kiểm</div>
                  <div className="mt-0.5 text-sm font-semibold text-vpay-ink">
                    {formatDurationVi(order.terms.inspection)}
                  </div>
                </div>
                <div className="rounded-lg bg-surface-low p-3">
                  <div className="text-[11px] text-vpay-muted">Hạn gửi hàng</div>
                  <div className="mt-0.5 text-sm font-semibold text-vpay-ink">
                    {formatDurationVi(order.terms.ship_window)}
                  </div>
                </div>
                <div className="rounded-lg bg-surface-low p-3">
                  <div className="text-[11px] text-vpay-muted">Hạn hoàn trả</div>
                  <div className="mt-0.5 text-sm font-semibold text-vpay-ink">
                    {formatDurationVi(order.terms.return_window)}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Counterparties */}
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Người bán (Seller)</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center gap-3">
                <Avatar className="h-10 w-10">
                  <AvatarFallback className="bg-primary text-xs font-bold text-white">
                    {order.seller.slice(0, 2)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="font-mono-tabular text-xs font-bold text-vpay-ink">
                    {shortenAddress(order.seller)}
                  </div>
                  <div className="break-all font-mono-tabular text-[11px] text-vpay-muted">
                    {order.seller}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Người mua (Buyer)</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center gap-3">
                <Avatar className="h-10 w-10">
                  <AvatarFallback className="bg-surface-container text-xs font-bold text-vpay-ink">
                    {order.buyer ? order.buyer.slice(0, 2) : "—"}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="font-mono-tabular text-xs font-bold text-vpay-ink">
                    {order.buyer ? shortenAddress(order.buyer) : "Chưa tham gia"}
                  </div>
                  <div className="break-all font-mono-tabular text-[11px] text-vpay-muted">
                    {order.buyer || "Đang chờ người mua chấp nhận lời mời"}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Shipments */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Truck className="h-4 w-4 text-vpay-emerald" />
                Vận chuyển ({order.shipments.length})
              </CardTitle>
              <Button asChild size="sm" variant="outline">
                <Link href={VPAY_ROUTES.APP_TX_TRACKING(order.id)}>
                  Chi tiết vận chuyển
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              {order.shipments.length === 0 ? (
                <p className="text-xs text-vpay-muted">
                  Chưa có vận đơn nào được khai báo.
                </p>
              ) : (
                order.shipments.map((s) => (
                  <div
                    key={`${s.leg}-${s.tracking}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-low p-3.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-vpay-ink">
                        {s.leg === "return" ? "Chiều hoàn hàng" : "Chiều giao đi"}{" "}
                        •{" "}
                        <span className="font-mono-tabular">{s.tracking}</span>
                      </div>
                      <div className="text-vpay-muted">
                        Cập nhật: {formatUnixTimestampVi(s.last_at)}
                      </div>
                    </div>
                    <StatusBadge status={s.status} />
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Evidence Vault */}
          <Card id="evidence">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                Kho chứng cứ SHA-256 ({order.evidence.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              {order.evidence.length === 0 ? (
                <p className="text-xs text-vpay-muted">
                  Chưa có tệp chứng cứ nào được tải lên.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {order.evidence.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-surface-low/60 p-3 text-xs sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-vpay-ink">
                          {ev.name}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-vpay-muted">
                          Bởi {shortenAddress(ev.actor)} •{" "}
                          {formatUnixTimestampVi(ev.at)}
                        </div>
                        <div className="break-all font-mono-tabular text-[10px] text-vpay-muted">
                          SHA-256: {ev.hash}
                        </div>
                      </div>
                      <Button asChild variant="outline" size="sm">
                        <a
                          href={escrowService.getEvidenceDownloadUrl(
                            order.id,
                            ev.id
                          )}
                        >
                          <Download className="h-3.5 w-3.5" />
                          Tải tệp
                        </a>
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {canUpload && (
                <div className="rounded-xl border border-dashed border-border bg-surface-low/40 p-4">
                  <label className="flex cursor-pointer flex-col gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-vpay-ink">
                      <Upload className="h-4 w-4 text-vpay-emerald" />
                      {uploading
                        ? "Đang tải lên và tính SHA-256..."
                        : "Nộp chứng cứ mới (PNG, JPEG, PDF, WebM · tối đa 5 MiB)"}
                    </span>
                    <Input
                      type="file"
                      disabled={uploading}
                      accept="image/png,image/jpeg,application/pdf,video/webm"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void handleEvidenceUpload(file);
                      }}
                    />
                  </label>
                </div>
              )}
              {canUpload && isSeller && ["AwaitingBuyer", "Reserved"].includes(order.phase) && (
                <div className="rounded-xl border border-dashed border-border p-4">
                  <label className="flex flex-col gap-2 text-sm font-medium">
                    Chia sẻ tệp giới thiệu sản phẩm
                    <span className="text-xs font-normal text-vpay-muted">
                      Người đã đăng nhập và có lời mời hợp lệ có thể xem tệp này.
                    </span>
                    <Input
                      type="file"
                      disabled={uploading}
                      accept="image/png,image/jpeg,application/pdf,video/webm"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (file) void handleEvidenceUpload(file, "product");
                      }}
                    />
                  </label>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Activity History */}
          <Card id="history">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">
                Nhật ký hoạt động ({order.history.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              {order.history.length === 0 ? (
                <p className="text-xs text-vpay-muted">Chưa có hoạt động.</p>
              ) : (
                order.history.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-start gap-3 border-b border-border/60 pb-3 text-xs last:border-b-0 last:pb-0"
                  >
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-vpay-ink">
                          {getLiveLabel(h.kind)}
                        </span>
                        <span className="font-mono-tabular text-[11px] text-vpay-muted">
                          {formatUnixTimestampVi(h.at)}
                        </span>
                      </div>
                      <p className="text-vpay-muted">
                        {formatActivitySummary(h)}
                      </p>
                      <div className="font-mono-tabular text-[11px] text-vpay-muted">
                        Thực hiện: {shortenAddress(h.actor)}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Sidebar: Financial Summary, Countdown & Ledger Receipts */}
        <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-4">
          <Card className="shadow-elevated">
            <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Wallet className="h-4 w-4 text-vpay-emerald" />
                Tài chính {getDealAsset(order)}
              </CardTitle>
              <Badge variant={unfunded ? "warning" : "emerald"}>
                {getLiveLabel(order.financial.payment)}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-sm">
              {(() => {
                const assetCode = getDealAsset(order);
                const principalMinor = getDealPrincipalMinor(order);
                const vndInfo = getDealVndInfo(order);
                return (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-vpay-muted">Giá trị hợp đồng</span>
                      <EscrowAmount
                        amount={principalMinor}
                        asset={assetCode}
                        vndAmount={vndInfo.vndAmount}
                        vndLabelMode={vndInfo.mode}
                        size="md"
                        className="items-end"
                      />
                    </div>
                    {vndInfo.vndAmount && (
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-vpay-muted">
                          Giá trị VND {vndInfo.mode === "locked" ? "(đã khóa)" : "(tham khảo)"}
                        </span>
                        <span className="font-mono-tabular font-semibold text-vpay-ink">
                          {formatVndInteger(vndInfo.vndAmount)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-vpay-muted">Phí nền tảng VPay</span>
                      <span className="font-mono-tabular font-semibold text-vpay-emerald">
                        0 {assetCode}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-vpay-muted">Phí mạng Stellar</span>
                      <span className="font-mono-tabular text-vpay-muted">
                        Trả riêng bằng XLM
                      </span>
                    </div>
                    <Separator />
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-vpay-muted">Đang khóa trong escrow</span>
                        <EscrowAmount
                          amount={
                            order.financial.lockedMinor ||
                            order.financial.lockedStroops
                          }
                          asset={assetCode}
                          size="sm"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-vpay-muted">Đã trả người mua</span>
                        {["Released", "Refunded", "Split"].includes(order.phase) && order.financial.payoutCheckedLedger == null
                          ? <span>Đang đối soát</span>
                          : <EscrowAmount
                          amount={
                            order.financial.paidBuyerMinor ||
                            order.financial.paidBuyerStroops
                          }
                          asset={assetCode}
                          size="sm"
                        />}
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-vpay-muted">Đã trả người bán</span>
                        {["Released", "Refunded", "Split"].includes(order.phase) && order.financial.payoutCheckedLedger == null
                          ? <span>Đang đối soát</span>
                          : <EscrowAmount
                          amount={
                            order.financial.paidSellerMinor ||
                            order.financial.paidSellerStroops
                          }
                          asset={assetCode}
                          size="sm"
                        />}
                      </div>
                      {(BigInt(order.financial.buyerUnclaimedMinor ?? "0") > 0n ||
                        BigInt(order.financial.sellerUnclaimedMinor ?? "0") > 0n) && (
                        <Link href={VPAY_ROUTES.APP_FINANCE_DETAIL(order.id)} className="font-medium underline">
                          Xem khoản tiền đang chờ nhận
                        </Link>
                      )}
                    </div>
                  </>
                );
              })()}
              <div className="grid grid-cols-2 gap-2 pt-2">
                <Button asChild variant="outline" size="sm">
                  <Link href={VPAY_ROUTES.APP_FINANCE_RECEIPT(order.id)}>
                    Biên nhận in
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link href={VPAY_ROUTES.APP_FINANCE_VERIFY(order.id)}>
                    Xác minh RPC
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Clock className="h-4 w-4 text-vpay-ink" />
                Mốc thời hạn xử lý
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {countdown ? (
                <div className="rounded-xl bg-primary p-3.5 text-white">
                  <div className="text-[11px] uppercase tracking-wider text-white/70">
                    Thời gian còn lại
                  </div>
                  <div className="mt-1 font-mono-tabular text-2xl font-bold text-vpay-lime">
                    {countdown.expired ? "Đã đến hạn" : countdown.label}
                  </div>
                  <div className="mt-1 text-[11px] text-white/75">
                    Mốc hạn: {formatUnixTimestampVi(deadline)}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg bg-surface-low p-3 text-vpay-muted">
                  {isFinalEscrowPhase(order.phase)
                    ? "Hợp đồng đã kết thúc trên hệ thống."
                    : "Chưa kích hoạt đồng hồ đếm ngược."}
                </div>
              )}
            </CardContent>
          </Card>

          <Card id="receipts">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Lock className="h-4 w-4 text-vpay-emerald" />
                Biên nhận sổ cái Stellar
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              {contractId && (
                <StellarTxBadge
                  hash={contractId}
                  label="Contract"
                  explorerUrl={stellarService.getExplorerContractUrl(contractId)}
                  className="w-full justify-between"
                />
              )}

              {order.ledgerReceipts.map((lr) => (
                <div
                  key={`${lr.revision}-${lr.hash}`}
                  className="space-y-1.5 rounded-lg bg-surface-low p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-vpay-ink">
                      {getLiveLabel(lr.phase)} (v{lr.revision})
                    </span>
                    <span className="font-mono-tabular text-[11px] text-vpay-muted">
                      Ledger #{lr.ledger}
                    </span>
                  </div>
                  {lr.hash && (
                    <StellarTxBadge
                      hash={lr.hash}
                      label="Tx"
                      className="w-full justify-between bg-surface-lowest"
                    />
                  )}
                </div>
              ))}

              {order.receipts.map((r) => (
                <div
                  key={r.hash}
                  className="space-y-1.5 rounded-lg border border-border p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-vpay-ink">
                      {getLiveLabel(r.action)}
                    </span>
                    <StatusBadge status={r.status} />
                  </div>
                  <StellarTxBadge
                    hash={r.hash}
                    label="Intent"
                    className="w-full justify-between"
                  />
                </div>
              ))}

              {order.ledgerReceipts.length === 0 &&
                order.receipts.length === 0 && (
                  <p className="text-vpay-muted">
                    Chưa có giao dịch on-chain nào được ghi nhận.
                  </p>
                )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
