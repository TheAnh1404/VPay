"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronRight,
  Landmark,
  Printer,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { CopyableAddress } from "@/components/features/transactions/CopyableAddress";
import { useOptionalAccount } from "@/components/live/session";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  getFinancialSettlementSummary,
  getReceiptActionLabel,
} from "@/components/features/finance/finance-helpers";
import {
  classifyWeb3Error,
  getDealVndInfo,
  getLiveLabel,
  type Web3ErrorGuidance,
} from "@/components/features/transactions/transaction-helpers";
import { errorMessage, isNotFoundError } from "@/lib/errors";
import { TERMS } from "@/lib/terminology";
import { walletForDeal } from "@/lib/wallet";
import {
  formatUnixTimestampVi,
  formatVndInteger,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { stellarService } from "@/services/stellar.service";
import type { LiveOrder } from "@/types/vpay";

interface FinanceDetailViewProps {
  financeId: string;
}

export function FinanceDetailView({ financeId }: FinanceDetailViewProps) {
  const user = useOptionalAccount()?.user;
  const { pushToast } = useToast();
  const [order, setOrder] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reconciling, setReconciling] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [enablingTrustline, setEnablingTrustline] = useState(false);
  const [claimAddress, setClaimAddress] = useState<string | null>(null);
  const [pendingClaim, setPendingClaim] = useState<{
    label: string;
    address: string;
    amount: string;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [reconcileMessage, setReconcileMessage] = useState("");
  const [reconcileError, setReconcileError] = useState("");
  const [claimGuidance, setClaimGuidance] = useState<Web3ErrorGuidance | null>(null);

  const loadDeal = useCallback(async () => {
    setError(null);
    try {
      const data = await escrowService.getDeal(financeId);
      setOrder(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [financeId]);

  useEffect(() => {
    setLoading(true);
    void loadDeal();
  }, [loadDeal]);

  const handleReconcile = async () => {
    if (!order) return;
    setReconciling(true);
    setReconcileError("");
    setReconcileMessage("");
    setClaimGuidance(null);
    try {
      const updated = await escrowService.reconcileDeal(order.id, walletForDeal(user, order));
      setOrder(updated);
      const msg = "Đã đối soát trạng thái tài chính mới nhất từ Stellar.";
      setReconcileMessage(msg);
      pushToast({ title: "Đối soát thành công", description: msg, tone: "emerald" });
    } catch (err) {
      const msg = errorMessage(err, "Chưa đối soát được với Stellar.");
      setReconcileError(msg);
      pushToast({ title: "Đối soát thất bại", description: msg, tone: "destructive" });
    } finally {
      setReconciling(false);
    }
  };

  const handleEnableTrustline = async (address: string) => {
    if (!order) return;
    setEnablingTrustline(true);
    setActionError("");
    setClaimGuidance(null);
    try {
      await escrowService.enableUsdcTrustline(address, order.escrowIssuer || undefined);
      const msg = "Đã kích hoạt trustline USDC thành công. Bạn có thể nhận tiền ngay.";
      setStatusMessage(msg);
      pushToast({ title: "Đã bật USDC cho ví", description: msg, tone: "emerald" });
    } catch (err) {
      setClaimGuidance(classifyWeb3Error(err, "Không thể kích hoạt trustline USDC."));
    } finally {
      setEnablingTrustline(false);
    }
  };

  const handleClaim = async (address: string) => {
    if (!order) return;
    setClaiming(true);
    setClaimAddress(address);
    setActionError("");
    setClaimGuidance(null);
    setStatusMessage("");
    try {
      await escrowService.invokeAction(order.id, address, { action: "claim" });
      const msg = "Đã gửi lệnh nhận tiền lên Stellar và đối soát lại số dư.";
      setOrder(await escrowService.reconcileDeal(order.id, address));
      setPendingClaim(null);
      setStatusMessage(msg);
      pushToast({ title: `${TERMS.CLAIM} thành công`, description: msg, tone: "emerald" });
    } catch (err) {
      const guidance = classifyWeb3Error(err, "Chưa hoàn tất thao tác nhận tiền.");
      setClaimGuidance(guidance);
      setActionError(guidance.message);
      setPendingClaim(null);
    } finally {
      setClaiming(false);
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
          title={`Không tìm thấy chứng từ #${financeId}`}
          description={
            error
              ? errorMessage(error, "Chứng từ không tồn tại hoặc ví không có quyền xem.")
              : "Chứng từ không tồn tại hoặc ví không có quyền xem."
          }
          actionLabel="Quay lại Ví & Biên nhận"
          actionHref={VPAY_ROUTES.APP_FINANCE}
        />
      );
    }
    return (
      <StateDisplay
        variant="error"
        title="Không thể tải chứng từ tài chính"
        description={errorMessage(error, "Đã xảy ra lỗi khi tải chứng từ tài chính.")}
        onAction={() => {
          setLoading(true);
          void loadDeal();
        }}
        secondaryActionLabel="Quay lại Ví & Biên nhận"
        secondaryActionHref={VPAY_ROUTES.APP_FINANCE}
      />
    );
  }

  const settlement = getFinancialSettlementSummary(order);
  const vndInfo = getDealVndInfo(order);
  const contractId = order.contract || stellarService.getContractAddress();
  const needsPayoutCheck = ["Released", "Refunded", "Split"].includes(order.phase) &&
    order.financial.payoutCheckedLedger == null;
  const unclaimed = [
    { label: "Người mua", address: order.buyer, amount: order.financial.buyerUnclaimedMinor },
    { label: "Người bán", address: order.seller, amount: order.financial.sellerUnclaimedMinor },
  ].filter((party) => BigInt(party.amount ?? "0") > 0n);

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-vpay-muted">
          <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
            Tổng quan
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link href={VPAY_ROUTES.APP_FINANCE} className="hover:text-vpay-ink">
            Ví &amp; Biên nhận
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-mono-tabular font-semibold text-vpay-ink">
            #{truncateMiddle(order.id, 7, 5)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="min-h-9" asChild>
            <Link href={VPAY_ROUTES.APP_FINANCE}>
              <ArrowLeft className="h-4 w-4" />
              Quay lại
            </Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9"
            disabled={reconciling}
            onClick={() => void handleReconcile()}
          >
            <RefreshCw
              className={`h-4 w-4 ${reconciling ? "animate-spin" : ""}`}
            />
            Đối soát Stellar
          </Button>
          <Button variant="outline" size="sm" className="min-h-9" asChild>
            <Link href={VPAY_ROUTES.APP_FINANCE_RECEIPT(order.id)}>
              <Printer className="h-4 w-4" />
              Biên nhận in
            </Link>
          </Button>
          <Button variant="default" size="sm" className="min-h-9" asChild>
            <Link href={VPAY_ROUTES.APP_FINANCE_VERIFY(order.id)}>
              <ShieldCheck className="h-4 w-4 text-vpay-lime" />
              Xác minh Stellar
            </Link>
          </Button>
        </div>
      </div>

      {reconcileError && (
        <Alert variant="destructive">
          <AlertDescription className="text-xs">{reconcileError}</AlertDescription>
        </Alert>
      )}
      {reconcileMessage && (
        <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
          <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
            {reconcileMessage}
          </AlertDescription>
        </Alert>
      )}
      {needsPayoutCheck && (
        <Alert>
          <AlertDescription>
            Stellar đã xác nhận phân bổ. VPay đang đối soát số tiền thực tế vào từng ví.
          </AlertDescription>
        </Alert>
      )}
      {(unclaimed.length > 0 || claimGuidance || actionError || statusMessage) && (
        <Card className="border-vpay-emerald/35 bg-vpay-emerald/[0.03]">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Wallet className="h-4 w-4 text-vpay-emerald" />
                Khoản tiền chờ {TERMS.CLAIM.toLowerCase()} từ hợp đồng
              </CardTitle>
              <Badge variant="outline" className="font-mono-tabular">
                #{truncateMiddle(order.id, 7, 5)} • {order.terms.title}
              </Badge>
            </div>
            <CardDescription>
              Dùng đúng {TERMS.VARIAL_WALLET} đã ghi nhận trong giao dịch. Với USDC, ví cần bật trustline và còn hạn mức nhận.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {claimGuidance ? (
              <Alert variant="destructive">
                <AlertDescription className="space-y-2 text-xs">
                  <p className="font-semibold">{claimGuidance.title}</p>
                  <p>{claimGuidance.message}</p>
                  <div className="flex flex-wrap gap-2">
                    {claimGuidance.recovery === "enable_trustline" && claimAddress && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-9"
                        disabled={enablingTrustline}
                        onClick={() => void handleEnableTrustline(claimAddress)}
                      >
                        {enablingTrustline ? "Đang mở Varial..." : "Kích hoạt USDC"}
                      </Button>
                    )}
                    {claimGuidance.recovery === "reconcile" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-9"
                        disabled={reconciling}
                        onClick={() => void handleReconcile()}
                      >
                        Đối soát Stellar ngay
                      </Button>
                    )}
                  </div>
                </AlertDescription>
              </Alert>
            ) : (
              actionError && (
                <Alert variant="destructive">
                  <AlertDescription className="text-xs">{actionError}</AlertDescription>
                </Alert>
              )
            )}
            {statusMessage && (
              <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
                <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
                  {statusMessage}
                </AlertDescription>
              </Alert>
            )}
            {unclaimed.map(({ label, address, amount }) => {
              const isOwnWallet = Boolean(
                address && (address === user?.address || user?.wallets?.includes(address))
              );
              return (
                <div
                  key={label}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-lowest p-3.5"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      <span>{label}</span>
                      {address && <CopyableAddress address={address} />}
                    </div>
                    <EscrowAmount
                      amount={amount ?? "0"}
                      asset={settlement.asset}
                      indicativeFxRate={order.activeQuote?.fxRateNum ?? order.indicativeFx?.fxRateNum}
                      indicativeFxDen={order.activeQuote?.fxRateDen ?? order.indicativeFx?.fxRateDen}
                    />
                    {!isOwnWallet && address && (
                      <p className="text-[11px] text-vpay-muted">
                        Chỉ tài khoản sở hữu ví này mới có thể ký nhận trên {TERMS.VARIAL_WALLET}.
                      </p>
                    )}
                  </div>
                  {isOwnWallet && address && (
                    <Button
                      type="button"
                      variant="accent"
                      disabled={claiming || reconciling}
                      onClick={() =>
                        setPendingClaim({
                          label,
                          address,
                          amount: amount ?? "0",
                        })
                      }
                    >
                      {claiming ? "Đang xử lý…" : `${TERMS.CLAIM} bằng ${TERMS.VARIAL_WALLET}`}
                    </Button>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Header Summary */}
      <Card>
        <CardContent className="flex flex-col justify-between gap-4 pt-6 lg:flex-row lg:items-start">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="font-mono-tabular">
                #{truncateMiddle(order.id, 8, 5)}
              </Badge>
              <StatusBadge status={order.phase} />
              <Badge variant="secondary">
                {getLiveLabel(order.financial.payment)}
              </Badge>
            </div>
            <h2 className="text-xl font-bold text-vpay-ink">
              {order.terms.title}
            </h2>
            <p className="text-xs text-vpay-muted">
              Tạo lúc {formatUnixTimestampVi(order.created)} •{" "}
              <Link
                href={VPAY_ROUTES.APP_TX_DETAIL(order.id)}
                className="font-semibold text-vpay-emerald hover:underline"
              >
                Mở chi tiết giao dịch →
              </Link>
            </p>
          </div>

          <div className="rounded-xl border border-border bg-surface-low px-4 py-3 lg:text-right">
            <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
              Giá trị hợp đồng ký quỹ
            </div>
            <EscrowAmount
              amount={settlement.totalStroops}
              asset={settlement.asset}
              vndAmount={vndInfo.vndAmount}
              vndLabelMode={vndInfo.mode}
              size="xl"
              showNetwork
              className="mt-1 lg:items-end"
            />
          </div>
        </CardContent>
      </Card>

      {/* Allocation & Settlement Breakdown */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Landmark className="h-4 w-4 text-vpay-emerald" />
              Phân bổ dòng tiền {settlement.asset} trong hợp đồng ký quỹ
            </CardTitle>
            <CardDescription>
              Phí nền tảng VPay: 0 {settlement.asset} (phí gas mạng Stellar trả bằng XLM) — 100% giá trị ký quỹ được phân bổ theo hợp đồng.
              {vndInfo.vndAmount ? ` Quy đổi VND: ${formatVndInteger(vndInfo.vndAmount)}.` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-surface-low/60 p-3.5">
                <div className="text-xs font-medium text-vpay-muted">
                  Đang khóa trong Escrow
                </div>
                <EscrowAmount
                  amount={settlement.lockedStroops}
                  asset={settlement.asset}
                  size="lg"
                  className="mt-1"
                />
              </div>
              <div className="rounded-lg border border-border bg-surface-low/60 p-3.5">
                <div className="text-xs font-medium text-vpay-muted">
                  {needsPayoutCheck ? "Phân bổ cho Người bán" : "Đã trả Người bán"}
                </div>
                <EscrowAmount
                  amount={needsPayoutCheck ? order.financial.allocatedSellerMinor ?? "0" : settlement.paidSellerStroops}
                  asset={settlement.asset}
                  size="lg"
                  className="mt-1"
                />
              </div>
              <div className="rounded-lg border border-border bg-surface-low/60 p-3.5">
                <div className="text-xs font-medium text-vpay-muted">
                  {needsPayoutCheck ? "Phân bổ cho Người mua" : "Đã hoàn Người mua"}
                </div>
                <EscrowAmount
                  amount={needsPayoutCheck ? order.financial.allocatedBuyerMinor ?? "0" : settlement.paidBuyerStroops}
                  asset={settlement.asset}
                  size="lg"
                  className="mt-1"
                />
              </div>
            </div>

            <Separator />

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface-lowest p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-vpay-muted">
                    Người bán (Seller)
                  </span>
                  <Badge variant="emerald" className="font-mono-tabular">
                    {needsPayoutCheck ? "Đang đối soát" : `${settlement.sellerPercent}% đã nhận`}
                  </Badge>
                </div>
                <div className="mt-2 flex items-center gap-1.5 text-xs text-vpay-muted">
                  <span>Ví:</span>
                  <CopyableAddress address={order.seller} />
                </div>
                <div className="mt-1 text-xs text-vpay-muted">
                  Dự kiến nhận:{" "}
                  <EscrowAmount
                    amount={settlement.expectedSellerStroops}
                    asset={settlement.asset}
                    size="sm"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border bg-surface-lowest p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-vpay-muted">
                    Người mua (Buyer)
                  </span>
                  <Badge variant="info" className="font-mono-tabular">
                    {needsPayoutCheck ? "Đang đối soát" : `${settlement.buyerPercent}% đã hoàn`}
                  </Badge>
                </div>
                <div className="mt-2 flex items-center gap-1.5 text-xs text-vpay-muted">
                  <span>Ví:</span>
                  {order.buyer ? (
                    <CopyableAddress address={order.buyer} />
                  ) : (
                    <span>Chưa tham gia</span>
                  )}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* On-chain Receipts */}
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="text-base">
              Biên nhận sổ cái ({order.ledgerReceipts.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 pt-4 text-xs">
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
                className="space-y-1.5 rounded-lg bg-surface-low p-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-vpay-ink">
                    {getLiveLabel(lr.phase)} (v{lr.revision})
                  </span>
                  <span className="font-mono-tabular text-vpay-muted">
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
                className="space-y-1.5 rounded-lg border border-border p-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-vpay-ink">
                    {getReceiptActionLabel(r.action)}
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
          </CardContent>
        </Card>
      </div>
      <ConfirmActionDialog
        open={Boolean(pendingClaim)}
        onOpenChange={(open) => {
          if (!open) setPendingClaim(null);
        }}
        tone="financial"
        title={`Xác nhận ${TERMS.CLAIM.toLowerCase()} về ví`}
        description="Hệ thống sẽ mở ví Varial để ký giao dịch rút khoản tiền chờ từ hợp đồng ký quỹ."
        confirmLabel={`Ký ${TERMS.CLAIM.toLowerCase()}`}
        busy={claiming}
        onConfirm={async () => {
          if (pendingClaim) await handleClaim(pendingClaim.address);
        }}
      >
        {pendingClaim && (
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-vpay-muted">Giao dịch</span>
              <span className="font-mono-tabular font-semibold text-vpay-ink">
                #{truncateMiddle(order.id, 7, 5)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-vpay-muted">Số tiền nhận</span>
              <EscrowAmount
                amount={pendingClaim.amount}
                asset={settlement.asset}
                indicativeFxRate={order.activeQuote?.fxRateNum ?? order.indicativeFx?.fxRateNum}
                indicativeFxDen={order.activeQuote?.fxRateDen ?? order.indicativeFx?.fxRateDen}
                size="sm"
                className="items-end"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-vpay-muted">Ví nhận ({pendingClaim.label})</span>
              <span className="font-mono-tabular font-semibold text-vpay-ink">
                {truncateMiddle(pendingClaim.address, 8, 6)}
              </span>
            </div>
          </div>
        )}
      </ConfirmActionDialog>
    </div>
  );
}
