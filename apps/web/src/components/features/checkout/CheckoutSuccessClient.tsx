"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { useSession } from "@/components/live/session";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
  getLiveLabel,
  isFinalEscrowPhase,
} from "@/components/features/transactions/transaction-helpers";
import {
  formatAssetFromBaseUnits,
  formatDurationVi,
  formatUnixTimestampVi,
  formatVndInteger,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { ApiFailure, stellarService } from "@/services/stellar.service";
import type { LiveOrder } from "@/types/vpay";
import { fundingState } from "./checkout-helpers";
import { walletForDeal } from "@/lib/wallet";

const unconfirmedCopy = {
  pending: ["Đang chờ Stellar xác nhận", "Hệ thống đang đối soát giao dịch. Kiểm tra trạng thái trước khi thử ký lại."],
  prepared: ["Đang chờ chữ ký từ ví", "Mở Varial để hoàn thành yêu cầu ký hiện tại. Nếu đã đóng ví, kiểm tra lại trạng thái lệnh."],
  cancelled: ["Giao dịch đã hủy", "Giao dịch này đã kết thúc trước khi ký quỹ."],
  failed: ["Ký quỹ chưa thành công", "Xem trạng thái thanh toán để kiểm tra lỗi hoặc thử lại khi đơn còn giữ chỗ."],
  expired: ["Phiên ký quỹ đã hết hạn", "Mở lại lời mời nếu còn hiệu lực hoặc liên hệ người bán để tiếp tục."],
  unfunded: ["Đơn chưa được ký quỹ", "Tiền sẽ được ghi nhận sau khi Stellar xác nhận giao dịch ký quỹ."],
} as const;

interface CheckoutSuccessClientProps {
  txId: string;
}

export function CheckoutSuccessClient({ txId }: CheckoutSuccessClientProps) {
  const session = useSession();
  const signedIn = Boolean(session.user);
  const [deal, setDeal] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [reconciling, setReconciling] = useState(false);
  const [reconcileError, setReconcileError] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusCode, setStatusCode] = useState<number | null>(null);
  const [receiptDownloaded, setReceiptDownloaded] = useState(false);

  const loadDeal = useCallback(async () => {
    if (!signedIn) return;
    setLoading(true);
    setErrorMsg(null);
    setStatusCode(null);
    try {
      const data = await escrowService.getDeal(txId);
      setDeal(data);
    } catch (err) {
      setDeal(null);
      if (err instanceof ApiFailure) setStatusCode(err.status);
      setErrorMsg(
        err instanceof Error ? err.message : "Không tải được thông tin xác nhận."
      );
    } finally {
      setLoading(false);
    }
  }, [signedIn, txId]);

  useEffect(() => {
    if (signedIn) {
      void loadDeal();
    } else if (session.user === null) {
      setLoading(false);
    }
  }, [signedIn, session.user, loadDeal]);

  const handleReconcile = async () => {
    if (!deal) return;
    setReconciling(true);
    setReconcileError("");
    try {
      const updated = await escrowService.reconcileDeal(deal.id);
      setDeal(updated);
    } catch (err) {
      setReconcileError(
        err instanceof Error ? err.message : "Không thể đối soát Stellar."
      );
    } finally {
      setReconciling(false);
    }
  };

  if (loading || session.user === undefined) {
    return <StateDisplay variant="loading" />;
  }

  if (!session.user) {
    return null;
  }

  if (errorMsg || !deal) {
    return (
      <StateDisplay
        variant={statusCode === 403 ? "403" : statusCode === 404 ? "404" : "error"}
        title={`Không tìm thấy biên nhận giao dịch #${txId}`}
        description={errorMsg ?? undefined}
        onAction={() => void loadDeal()}
        secondaryActionLabel="Về danh sách giao dịch"
        secondaryActionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
      />
    );
  }

  const state = fundingState(deal);
  if (state !== "confirmed") {
    const [title, description] = unconfirmedCopy[state];
    const canReconcile = state === "pending" || state === "prepared";
    const canCheckout =
      walletForDeal(session.user, deal) === deal.buyer &&
      deal.phase === "Reserved" && deal.reserved_until > Date.now() / 1000;
    return (
      <Card className="mx-auto max-w-2xl">
        <CardHeader>
          <StatusBadge status={deal.phase} />
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-vpay-muted">{description}</p>
          {reconcileError && <p role="alert" className="text-sm text-vpay-danger">{reconcileError}</p>}
          <div className="flex flex-wrap gap-2">
            {canReconcile && (
              <Button onClick={handleReconcile} disabled={reconciling}>
                {reconciling ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Kiểm tra xác nhận Stellar
              </Button>
            )}
            {canCheckout && (
              <Button variant="accent" asChild>
                <Link href={VPAY_ROUTES.CHECKOUT(deal.id)}>Tiếp tục ký quỹ</Link>
              </Button>
            )}
            <Button variant="outline" asChild>
              <Link href={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}>Xem chi tiết giao dịch</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const contractId = deal.contract || stellarService.getContractAddress();
  const assetCode = getDealAsset(deal);
  const principalMinor = getDealPrincipalMinor(deal);
  const vndInfo = getDealVndInfo(deal);
  const settled = isFinalEscrowPhase(deal.phase);
  const primaryLedger = deal.ledgerReceipts.find((receipt) => receipt.phase === "Funded");
  const primaryIntent = deal.receipts.find(
    (receipt) => receipt.action === "fund" && receipt.status === "Confirmed"
  );
  const primaryHash = primaryLedger?.hash || primaryIntent?.hash || "";

  const handleDownloadReceipt = () => {
    const content = [
      `VPAY ESCROW PROTOCOL - BIEN NHAN KY QUY ${assetCode}`,
      "===========================================",
      `Ma giao dich: ${deal.id}`,
      `San pham: ${deal.terms.title}`,
      `So luong: ${deal.terms.quantity}`,
      `Trang thai: ${deal.phase} (revision ${deal.revision})`,
      `Nguoi mua: ${deal.buyer ?? "—"}`,
      `Nguoi ban: ${deal.seller}`,
      `Tai san ky quy: ${assetCode}${deal.escrowIssuer ? ` (Issuer: ${deal.escrowIssuer})` : ""}`,
      `Gia tri ky quy: ${formatAssetFromBaseUnits(principalMinor, assetCode, { showUnit: true })} (${principalMinor} base units)`,
      ...(vndInfo.vndAmount
        ? [
            `Gia tri quy doi VND (${vndInfo.mode === "locked" ? "khoa ty gia" : "tham khao"}): ${formatVndInteger(vndInfo.vndAmount)}`,
          ]
        : []),
      `Phi nen tang: 0 ${assetCode} (Phi gas mang tra rieng bang XLM)`,
      `Hau kiem: ${formatDurationVi(deal.terms.inspection)}`,
      `Soroban Contract ID: ${contractId || "—"}`,
      `Stellar Tx Hash: ${primaryHash || "Chua co ma giao dich goc trong bien nhan"}`,
    ].join("\n");

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `bien-nhan-ky-quy-${deal.id}.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    setReceiptDownloaded(true);
    window.setTimeout(() => setReceiptDownloaded(false), 3000);
  };

  return (
    <div className="space-y-8">
      <section className="mx-auto flex max-w-2xl flex-col items-center text-center">
        <div className="relative mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-vpay-emerald/15">
          <div className="relative z-10 flex h-14 w-14 items-center justify-center rounded-full bg-vpay-emerald text-white shadow-elevated">
            <Check className="h-8 w-8 stroke-[2.5]" />
          </div>
        </div>

        <Badge variant="emerald" className="mb-3 px-3 py-1 uppercase">
          Ký quỹ đã được Stellar xác nhận
        </Badge>

        <h1 className="text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
          {settled ? getLiveLabel(deal.phase) : `Đã ký quỹ ${assetCode} trên Soroban`}
        </h1>

        <p className="mt-3 text-sm leading-relaxed text-vpay-muted">
          Mã giao dịch:{" "}
          <span className="font-mono-tabular font-semibold text-vpay-ink">
            #{deal.id}
          </span>{" "}
          • Giá trị ký quỹ:{" "}
          <strong className="font-mono-tabular text-vpay-ink">
            {formatAssetFromBaseUnits(principalMinor, assetCode, { showUnit: true })}
          </strong>
          {vndInfo.vndAmount && (
            <>
              {" "}
              (
              <strong className="font-mono-tabular text-vpay-ink">
                {formatVndInteger(vndInfo.vndAmount)}
              </strong>
              )
            </>
          )}{" "}
          trên mạng Stellar.
        </p>

      </section>

      {deal.phase === "Funded" && <Alert variant="emerald" className="rounded-xl p-5">
        <Lock className="h-5 w-5" />
        <AlertTitle className="flex flex-wrap items-center gap-2 text-base">
          <span>Quỹ {assetCode} được cô lập trên hợp đồng Soroban</span>
          <StatusBadge status={deal.phase} />
        </AlertTitle>
        <AlertDescription className="mt-1 text-sm leading-relaxed">
          Người bán chỉ nhận giải ngân sau khi hàng hóa được giao thành công và
          hoàn tất cửa sổ hậu kiểm{" "}
          <strong>{formatDurationVi(deal.terms.inspection)}</strong>. Nếu hàng
          hóa không đúng cam kết, bạn có quyền mở khiếu nại trực tiếp trên chuỗi.
        </AlertDescription>
      </Alert>}

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <Card className="rounded-xl">
            <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
              <CardTitle className="text-base">Thông tin giao dịch</CardTitle>
              <StatusBadge status={deal.phase} />
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <div className="flex items-start gap-4 rounded-xl bg-surface-low p-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-primary text-vpay-lime">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-bold text-vpay-ink">
                    {deal.terms.title}
                  </h2>
                  {deal.terms.description && (
                    <p className="mt-1 text-xs leading-relaxed text-vpay-muted">
                      {deal.terms.description}
                    </p>
                  )}
                  <p className="mt-1.5 text-xs font-medium text-vpay-emerald">
                    Số lượng: {deal.terms.quantity} • Hạn gửi hàng:{" "}
                    {formatDurationVi(deal.terms.ship_window)} • Hậu kiểm:{" "}
                    {formatDurationVi(deal.terms.inspection)}
                  </p>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-vpay-muted">Số {assetCode} đang khóa</span>
                  <EscrowAmount
                    amount={deal.financial.lockedMinor ?? deal.financial.lockedStroops}
                    asset={assetCode}
                    vndAmount={vndInfo.vndAmount}
                    vndLabelMode={vndInfo.mode}
                    size="sm"
                    className="items-end"
                  />
                </div>
                <div className="flex justify-between">
                  <span className="text-vpay-muted">Phí nền tảng VPay</span>
                  <span className="font-mono-tabular font-semibold text-vpay-emerald">
                    0 {assetCode} (Gas mạng trả bằng XLM)
                  </span>
                </div>
                <Separator />
                <div className="flex justify-between">
                  <span className="text-vpay-muted">Người mua</span>
                  <code className="font-mono-tabular font-semibold text-vpay-ink">
                    {deal.buyer ? truncateMiddle(deal.buyer, 8, 6) : "—"}
                  </code>
                </div>
                <div className="flex justify-between">
                  <span className="text-vpay-muted">Người bán</span>
                  <code className="font-mono-tabular font-semibold text-vpay-ink">
                    {truncateMiddle(deal.seller, 8, 6)}
                  </code>
                </div>
                {deal.deadline > 0 && (
                  <div className="flex justify-between">
                    <span className="text-vpay-muted">Mốc hạn hiện tại</span>
                    <span className="inline-flex items-center gap-1 font-mono-tabular font-semibold text-vpay-ink">
                      <Clock className="h-3.5 w-3.5 text-vpay-emerald" />
                      {formatUnixTimestampVi(deal.deadline)}
                    </span>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Ledger & Intent Receipts */}
          <Card className="rounded-xl">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Terminal className="h-4 w-4 text-vpay-emerald" />
                Biên nhận sổ cái Stellar (Ledger &amp; Intent Receipts)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-xs">
              {contractId && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-low p-3">
                  <span className="font-medium text-vpay-muted">
                    Soroban Contract
                  </span>
                  <a
                    href={stellarService.getExplorerContractUrl(contractId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono-tabular font-semibold text-vpay-emerald hover:underline"
                  >
                    {truncateMiddle(contractId, 8, 6)}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}

              {deal.ledgerReceipts.length > 0 ? (
                deal.ledgerReceipts.map((lr) => (
                  <div
                    key={`${lr.revision}-${lr.hash}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface p-3"
                  >
                    <div>
                      <p className="font-semibold text-vpay-ink">
                        Rev {lr.revision} • {lr.phase}
                      </p>
                      <p className="text-[11px] text-vpay-muted">
                        Ledger #{lr.ledger} • {formatUnixTimestampVi(lr.at)}
                      </p>
                    </div>
                    <StellarTxBadge hash={lr.hash} label="Ledger Tx" />
                  </div>
                ))
              ) : deal.receipts.length > 0 ? (
                deal.receipts.map((r) => (
                  <div
                    key={r.hash}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface p-3"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tabular font-semibold text-vpay-ink">
                        {r.action}
                      </span>
                      <StatusBadge status={r.status} />
                    </div>
                    <StellarTxBadge hash={r.hash} label="Intent" />
                  </div>
                ))
              ) : (
                <p className="text-vpay-muted">
                  Chưa có biên nhận sổ cái được ghi nhận.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-5">
          <Card className="rounded-xl shadow-elevated">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">Bước tiếp theo</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              <Button variant="accent" size="lg" className="w-full" asChild>
                <Link href={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}>
                  Mở chi tiết giao dịch #{deal.id}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>

              <Button variant="outline" className="w-full" asChild>
                <Link href={VPAY_ROUTES.APP_FINANCE_RECEIPT(deal.id)}>
                  Xem biên nhận &amp; đối soát tài chính
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>

              <Button
                type="button"
                variant="secondary"
                className="w-full"
                onClick={handleDownloadReceipt}
              >
                <Download className="h-4 w-4" />
                {receiptDownloaded ? "Đã tải biên nhận (.txt)" : "Tải biên nhận (.txt)"}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
