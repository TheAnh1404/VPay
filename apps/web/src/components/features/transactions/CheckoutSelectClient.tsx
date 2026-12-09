"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  WalletCards,
  XCircle,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { useSession } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import {
  classifyWeb3Error,
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
  type Web3ErrorGuidance,
} from "@/components/features/transactions/transaction-helpers";
import {
  formatAssetFromBaseUnits,
  formatDurationVi,
  formatUnixTimestampVi,
  formatVndInteger,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { ApiFailure } from "@/services/stellar.service";
import type { LiveOrder, PreflightResult, QuoteDTO } from "@/types/vpay";
import { fundingState } from "@/components/features/checkout/checkout-helpers";

interface CheckoutSelectClientProps {
  txId: string;
}

const POLL_BACKOFF_MS = [2000, 3000, 5000, 8000, 10000, 10000, 7000];

export function CheckoutSelectClient({ txId }: CheckoutSelectClientProps) {
  const router = useRouter();
  const session = useSession();
  const signedIn = Boolean(session.user);
  const [deal, setDeal] = useState<LiveOrder | null>(null);
  const wallet = walletForDeal(session.user, deal);
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusCode, setStatusCode] = useState<number | null>(null);

  const [signing, setSigning] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [enablingTrustline, setEnablingTrustline] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [submittedHash, setSubmittedHash] = useState<string | null>(null);
  const [errorGuidance, setErrorGuidance] = useState<Web3ErrorGuidance | null>(
    null
  );
  const [quoteReconfirmed, setQuoteReconfirmed] = useState(true);
  const [lastQuoteUsdc, setLastQuoteUsdc] = useState<string | null>(null);

  const [reservationCountdown, setReservationCountdown] = useState(() =>
    getUnixCountdownParts(0)
  );
  const [quoteCountdown, setQuoteCountdown] = useState(() =>
    getUnixCountdownParts(0)
  );
  const autoQuotedDealRef = useRef<string | null>(null);

  const loadPreflight = useCallback(async (id: string, walletAddress?: string) => {
    setPreflightLoading(true);
    try {
      const pf = await escrowService.getPreflight(id, walletAddress);
      setPreflight(pf);
      return pf;
    } catch {
      return null;
    } finally {
      setPreflightLoading(false);
    }
  }, []);

  const loadDeal = useCallback(async () => {
    if (!signedIn) return;
    setLoading(true);
    setLoadError(null);
    setStatusCode(null);
    try {
      const data = await escrowService.getDeal(txId);
      setDeal(data);
      if (["Reserved", "Processing"].includes(data.phase)) {
        void loadPreflight(data.id, walletForDeal(session.user, data));
      }
    } catch (err) {
      setDeal(null);
      if (err instanceof ApiFailure) {
        setStatusCode(err.status);
      }
      setLoadError(
        err instanceof Error ? err.message : "Không tải được thông tin giao dịch."
      );
    } finally {
      setLoading(false);
    }
  }, [signedIn, txId, loadPreflight, session.user]);

  useEffect(() => {
    if (signedIn) {
      void loadDeal();
    } else if (session.user === null) {
      setLoading(false);
    }
  }, [signedIn, session.user, loadDeal]);

  const activeQuote: QuoteDTO | null =
    preflight?.quote ?? deal?.activeQuote ?? null;

  const hasPendingFund = useMemo(() => {
    if (!deal) return false;
    return (
      deal.phase === "Processing" ||
      deal.receipts.some(
        (r) =>
          r.action === "fund" &&
          ["Prepared", "Submitted", "RecoveryRequired"].includes(r.status)
      )
    );
  }, [deal]);

  const isVndQuoted =
    (deal?.pricingMode || deal?.terms.pricingMode) === "VND_QUOTED";

  const handleRefreshQuote = useCallback(
    async (isAuto = false) => {
      if (!deal || hasPendingFund) return;
      if (!isAuto) setErrorGuidance(null);
      setQuoting(true);
      try {
        const previousMinor = activeQuote?.roundedUsdcMinor ?? null;
        const quote = await escrowService.createQuote(deal.id, {
          version: deal.version,
          hash: deal.hash,
          walletAddress: wallet,
        });
        if (
          !isAuto &&
          previousMinor &&
          previousMinor !== quote.roundedUsdcMinor
        ) {
          setLastQuoteUsdc(previousMinor);
          setQuoteReconfirmed(false);
        } else {
          setQuoteReconfirmed(true);
        }
        const [updatedDeal] = await Promise.all([
          escrowService.getDeal(deal.id),
          loadPreflight(deal.id, wallet),
        ]);
        setDeal(updatedDeal);
      } catch (err) {
        if (!isAuto) {
          setErrorGuidance(
            classifyWeb3Error(err, "Không thể tạo báo giá USDC mới.")
          );
        }
      } finally {
        setQuoting(false);
      }
    },
    [deal, hasPendingFund, activeQuote?.roundedUsdcMinor, loadPreflight, wallet]
  );

  // Auto-generate initial quote for VND_QUOTED when buyer arrives in Reserved without active quote
  useEffect(() => {
    if (
      !deal ||
      !wallet ||
      deal.buyer !== wallet ||
      deal.phase !== "Reserved" ||
      !isVndQuoted ||
      hasPendingFund ||
      activeQuote ||
      autoQuotedDealRef.current === `${deal.id}:${deal.version}`
    ) {
      return;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (deal.reserved_until > 0 && deal.reserved_until <= nowSec) return;
    autoQuotedDealRef.current = `${deal.id}:${deal.version}`;
    void handleRefreshQuote(true);
  }, [
    deal,
    wallet,
    isVndQuoted,
    hasPendingFund,
    activeQuote,
    handleRefreshQuote,
  ]);

  // Countdown timers for reservation & FX quote
  useEffect(() => {
    const resTarget = deal?.reserved_until || 0;
    const qTarget = isVndQuoted && activeQuote ? activeQuote.expiresAt : 0;
    setReservationCountdown(getUnixCountdownParts(resTarget));
    setQuoteCountdown(getUnixCountdownParts(qTarget));
    if (!resTarget && !qTarget) return;
    const timer = window.setInterval(() => {
      setReservationCountdown(getUnixCountdownParts(resTarget));
      setQuoteCountdown(getUnixCountdownParts(qTarget));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deal?.reserved_until, isVndQuoted, activeQuote]);

  const handleReconcile = useCallback(async () => {
    if (!deal) return;
    setErrorGuidance(null);
    setReconciling(true);
    try {
      const updated = await escrowService.reconcileDeal(deal.id, wallet);
      setDeal(updated);
      if (fundingState(updated) === "confirmed") {
        router.push(VPAY_ROUTES.CHECKOUT_SUCCESS(updated.id));
        return;
      }
      if (["Reserved", "Processing"].includes(updated.phase)) {
        await loadPreflight(updated.id, wallet);
      }
    } catch (err) {
      setErrorGuidance(
        classifyWeb3Error(err, "Chưa thể đối soát với Stellar.")
      );
    } finally {
      setReconciling(false);
    }
  }, [deal, router, loadPreflight, wallet]);

  // Auto-poll reconcile while Processing / pending fund tx is in-flight
  const pendingDealId = deal?.id;
  useEffect(() => {
    if (!pendingDealId || !hasPendingFund) return;
    let cancelled = false;
    async function poll(targetId: string) {
      for (const delay of POLL_BACKOFF_MS) {
        if (cancelled) return;
        await new Promise((r) => setTimeout(r, delay));
        if (cancelled) return;
        try {
          const updated = await escrowService.reconcileDeal(targetId, wallet);
          if (cancelled) return;
          setDeal(updated);
          if (fundingState(updated) === "confirmed") {
            router.push(VPAY_ROUTES.CHECKOUT_SUCCESS(updated.id));
            return;
          }
          const stillPending =
            updated.phase === "Processing" ||
            updated.receipts.some(
              (r) =>
                r.action === "fund" &&
                ["Prepared", "Submitted", "RecoveryRequired"].includes(r.status)
            );
          if (!stillPending) {
            await loadPreflight(updated.id, wallet);
            return;
          }
        } catch {
          // Continue backoff retries
        }
      }
    }
    void poll(pendingDealId);
    return () => {
      cancelled = true;
    };
  }, [pendingDealId, hasPendingFund, router, loadPreflight, wallet]);

  const handleEnableTrustline = async () => {
    if (!deal || !wallet || deal.buyer !== wallet) return;
    setErrorGuidance(null);
    setEnablingTrustline(true);
    try {
      await escrowService.enableUsdcTrustline(
        wallet,
        preflight?.escrowIssuer || deal.escrowIssuer || undefined
      );
      await new Promise((r) => setTimeout(r, 1500));
      await loadPreflight(deal.id, wallet);
    } catch (err) {
      setErrorGuidance(
        classifyWeb3Error(err, "Không thể kích hoạt trustline USDC Circle.")
      );
    } finally {
      setEnablingTrustline(false);
    }
  };

  const handleFund = async () => {
    if (!deal || !wallet || deal.buyer !== wallet || hasPendingFund) return;
    setErrorGuidance(null);
    setSigning(true);
    try {
      const res = await escrowService.invokeAction(deal.id, wallet, {
        action: "fund",
        version: deal.version,
        hash: deal.hash,
        ...(isVndQuoted && activeQuote ? { quoteId: activeQuote.id } : {}),
      });
      if ("hash" in res && res.hash) {
        setSubmittedHash(res.hash);
      }

      let current = await escrowService.reconcileDeal(deal.id, wallet);
      for (const delay of [1500, 2500, 4000, 6000]) {
        if (current.phase !== "Processing") break;
        await new Promise((r) => setTimeout(r, delay));
        current = await escrowService.reconcileDeal(deal.id, wallet);
      }
      setDeal(current);

      if (fundingState(current) === "confirmed") {
        router.push(VPAY_ROUTES.CHECKOUT_SUCCESS(current.id));
        return;
      }
      await loadPreflight(current.id, wallet);
    } catch (err) {
      setErrorGuidance(
        classifyWeb3Error(err, "Không thể ký hoặc gửi giao dịch nạp ký quỹ.")
      );
      await escrowService.getDeal(deal.id).then(setDeal).catch(() => {});
    } finally {
      setSigning(false);
    }
  };

  const handleLeave = async () => {
    if (!deal) return;
    setErrorGuidance(null);
    setLeaving(true);
    try {
      await escrowService.leaveDeal(deal.id, wallet);
      router.push(VPAY_ROUTES.APP_TRANSACTIONS());
    } catch (err) {
      setErrorGuidance(
        classifyWeb3Error(err, "Không thể rời giữ chỗ giao dịch.")
      );
    } finally {
      setLeaving(false);
    }
  };

  if (loading || session.user === undefined) {
    return <StateDisplay variant="loading" />;
  }

  if (!session.user) {
    return null;
  }

  if (loadError || !deal) {
    if (statusCode === 403) {
      return (
        <StateDisplay
          variant="403"
          title="Chưa có quyền mở phiên thanh toán này"
          description="Hãy mở lại liên kết mời từ người bán để chấp nhận điều khoản hoặc kiểm tra tài khoản VPay đã giữ chỗ."
          actionLabel="Nhập mã mời / Tham gia đơn"
          actionHref={VPAY_ROUTES.JOIN_ROOT}
          secondaryActionLabel="Về danh sách giao dịch"
          secondaryActionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
        />
      );
    }
    if (statusCode === 404) {
      return (
        <StateDisplay
          variant="404"
          title={`Không tìm thấy giao dịch #${truncateMiddle(txId, 8, 5)}`}
          description={loadError ?? undefined}
          actionLabel="Về danh sách giao dịch"
          actionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
          secondaryActionLabel="Về bảng điều khiển"
          secondaryActionHref={VPAY_ROUTES.APP_DASHBOARD}
        />
      );
    }
    return (
      <StateDisplay
        variant="error"
        title={`Không thể mở phiên thanh toán #${truncateMiddle(txId, 8, 5)}`}
        description={loadError ?? undefined}
        onAction={() => void loadDeal()}
        secondaryActionLabel="Về danh sách giao dịch"
        secondaryActionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
      />
    );
  }

  const assetCode = getDealAsset(deal);
  const principalMinor =
    (isVndQuoted && activeQuote?.roundedUsdcMinor) ||
    preflight?.requiredAmountMinor ||
    getDealPrincipalMinor(deal);
  const vndInfo = getDealVndInfo(deal);
  const isBuyer = Boolean(wallet && deal.buyer === wallet);
  const alreadyFunded = fundingState(deal) === "confirmed";
  const canShowPayment = isBuyer && !alreadyFunded &&
    (deal.phase === "Reserved" || deal.phase === "Processing");

  const quoteMissingOrExpired =
    isVndQuoted && (!activeQuote || quoteCountdown.expired);

  const preflightPassed = preflight ? preflight.ok : false;

  const canFund =
    isBuyer &&
    !session.user?.tradingRestricted &&
    deal.phase === "Reserved" &&
    !hasPendingFund &&
    !reservationCountdown.expired &&
    !quoteMissingOrExpired &&
    quoteReconfirmed &&
    preflightPassed;

  const latestFundReceipt = [...deal.receipts]
    .reverse()
    .find((r) => r.action === "fund");
  const estimatedFeeStroops = preflight?.estimatedFeeStroops || "1000000";

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface-lowest p-4 shadow-card md:flex-row md:items-center">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
          <Link
            href={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}
            className="inline-flex items-center gap-1 text-vpay-muted hover:text-vpay-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Chi tiết #{deal.id}
          </Link>
          <span className="text-vpay-muted">/</span>
          <Badge variant="accent">Ký nạp {assetCode} (Soroban fund)</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={deal.phase} />
          <Badge variant="outline" className="font-mono-tabular">
            v{deal.version} • rev {deal.revision}
          </Badge>
        </div>
      </div>

      {!isBuyer && (
        <StateDisplay
          variant="403"
          title="Ví hiện tại không phải Người mua giữ chỗ đơn này"
          description={`Giao dịch #${deal.id} hiện thuộc người mua ${deal.buyer ? truncateMiddle(deal.buyer, 6, 4) : "chưa xác định"}.`}
          actionLabel="Xem chi tiết giao dịch"
          actionHref={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}
        />
      )}

      {isBuyer && alreadyFunded && (
        <Alert variant="emerald" className="rounded-xl p-5">
          <CheckCircle2 className="h-5 w-5" />
          <AlertTitle className="text-base">
            Stellar đã xác nhận khoản ký quỹ {assetCode}
          </AlertTitle>
          <AlertDescription className="mt-2 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span>
              Đơn hàng đang ở trạng thái <strong>{deal.phase}</strong>. Xem biên
              lai xác nhận hoặc theo dõi giao nhận.
            </span>
            <Button variant="emerald" size="sm" asChild>
              <Link href={VPAY_ROUTES.CHECKOUT_SUCCESS(deal.id)}>
                Xem trang xác nhận thành công
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {isBuyer && !alreadyFunded && !canShowPayment && (
        <StateDisplay
          variant="expired"
          title={deal.phase === "Cancelled" ? "Giao dịch đã hủy" : "Đơn cần được giữ chỗ để thanh toán"}
          description="Xem chi tiết giao dịch để biết trạng thái hiện tại."
          actionLabel="Về chi tiết giao dịch"
          actionHref={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}
        />
      )}

      {canShowPayment && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <Card className="rounded-xl">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <WalletCards className="h-4 w-4 text-vpay-emerald" />
                  {assetCode === "USDC"
                    ? "Thanh toán ký quỹ bằng Circle USDC"
                    : "Thanh toán ký quỹ bằng XLM"}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5 pt-5">
                {assetCode === "USDC" && !isVndQuoted && (
                  <p className="text-sm text-vpay-muted">
                    Bạn sẽ ký nạp đúng số USDC trong điều khoản bằng Varial.
                    Phí mạng Stellar trả riêng bằng XLM.
                  </p>
                )}
                {/* Reservation & Quote Timers */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-border bg-surface-low p-4">
                    <div className="flex items-center justify-between text-xs font-medium text-vpay-muted">
                      <span>Thời hạn giữ chỗ</span>
                      <Clock className="h-3.5 w-3.5 text-vpay-emerald" />
                    </div>
                    <div className="mt-1 font-mono-tabular text-2xl font-bold text-vpay-ink">
                      {deal.reserved_until ? reservationCountdown.label : "—"}
                    </div>
                    {deal.reserved_until > 0 && (
                      <span className="text-[11px] text-vpay-muted">
                        Hết hạn: {formatUnixTimestampVi(deal.reserved_until)}
                      </span>
                    )}
                  </div>

                  {isVndQuoted && (
                    <div className="rounded-xl border border-border bg-surface-low p-4">
                      <div className="flex items-center justify-between text-xs font-medium text-vpay-muted">
                        <span>Hiệu lực tỷ giá VND → USDC</span>
                        <Badge
                          variant={
                            activeQuote && !quoteCountdown.expired
                              ? "emerald"
                              : "warning"
                          }
                        >
                          {activeQuote && !quoteCountdown.expired
                            ? "Đang khóa"
                            : "Hết hạn"}
                        </Badge>
                      </div>
                      <div className="mt-1 font-mono-tabular text-2xl font-bold text-vpay-ink">
                        {activeQuote ? quoteCountdown.label : "—"}
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-vpay-muted">
                        <span>
                          {activeQuote
                            ? `1 USDC = ${activeQuote.fxRateDisplay} ₫`
                            : "Chưa có tỷ giá khóa"}
                        </span>
                        {!hasPendingFund && !reservationCountdown.expired && (
                          <button
                            type="button"
                            disabled={quoting}
                            onClick={() => void handleRefreshQuote(false)}
                            className="font-semibold text-vpay-emerald hover:underline disabled:opacity-50"
                          >
                            {quoting ? "Đang lấy..." : "Lấy tỷ giá mới"}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Quote Re-confirmation notice when rate changed */}
                {!quoteReconfirmed && activeQuote && (
                  <Alert variant="warning">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Số USDC quy đổi đã cập nhật theo tỷ giá mới</AlertTitle>
                    <AlertDescription className="mt-2 space-y-2.5 text-xs">
                      <p>
                        Số USDC cần khóa thay đổi từ{" "}
                        <strong className="font-mono-tabular">
                          {formatAssetFromBaseUnits(lastQuoteUsdc, "USDC", {
                            showUnit: true,
                          })}
                        </strong>{" "}
                        thành{" "}
                        <strong className="font-mono-tabular">
                          {formatAssetFromBaseUnits(
                            activeQuote.roundedUsdcMinor,
                            "USDC",
                            { showUnit: true }
                          )}
                        </strong>{" "}
                        (tương đương {formatVndInteger(activeQuote.priceVnd)}).
                      </p>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id="reconfirm-quote"
                          checked={quoteReconfirmed}
                          onCheckedChange={(v) => setQuoteReconfirmed(Boolean(v))}
                        />
                        <Label htmlFor="reconfirm-quote" className="text-xs font-semibold">
                          Tôi đồng ý ký nạp số USDC mới này
                        </Label>
                      </div>
                    </AlertDescription>
                  </Alert>
                )}

                {/* Pending / Recovery Lockout Banner */}
                {hasPendingFund && (
                  <Alert variant="info">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <AlertTitle>
                      {latestFundReceipt?.status === "Prepared"
                        ? "Đã tạo lệnh nạp ký quỹ — Chờ chữ ký hoặc hết hạn"
                        : "Đang có giao dịch nạp ký quỹ chờ xác nhận trên Stellar"}
                    </AlertTitle>
                    <AlertDescription className="mt-1 space-y-2 text-xs">
                      <p>
                        {latestFundReceipt?.status === "Prepared"
                          ? "Lệnh đã được chuẩn bị trên hệ thống (nút ký tạm khóa để tránh nạp trùng). Nếu bạn đã đóng ví Varial chưa ký, hãy chờ hết hạn lệnh và bấm Đối soát Stellar."
                          : "Nút ký đã được khóa tự động để tránh nạp trùng 2 lần. Hệ thống đang tự động đối soát sổ cái Soroban."}
                      </p>
                      {(submittedHash || latestFundReceipt?.hash) && (
                        <StellarTxBadge
                          hash={submittedHash || latestFundReceipt!.hash}
                          label="Intent"
                        />
                      )}
                    </AlertDescription>
                  </Alert>
                )}

                {/* Expired Reservation / Quote Banners */}
                {reservationCountdown.expired && (
                  <Alert variant="warning">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Hết thời gian giữ chỗ</AlertTitle>
                    <AlertDescription className="text-xs">
                      Nếu bạn đã ký lệnh trước đó, hãy bấm Đối soát Stellar để
                      kiểm tra sổ cái. Nếu chưa ký, giữ chỗ sẽ được giải phóng.
                    </AlertDescription>
                  </Alert>
                )}

                {!reservationCountdown.expired &&
                  isVndQuoted &&
                  quoteMissingOrExpired && (
                    <Alert variant="warning">
                      <AlertCircle className="h-4 w-4" />
                      <AlertTitle>
                        {activeQuote
                          ? "Tỷ giá VND → USDC đã hết hạn"
                          : "Cần khóa tỷ giá VND → USDC trước khi ký"}
                      </AlertTitle>
                      <AlertDescription className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>
                          {hasPendingFund
                            ? "Đang có giao dịch chờ xác nhận — hãy đối soát Stellar trước khi lấy tỷ giá mới."
                            : "Lấy tỷ giá mới để chốt chính xác số Circle USDC trước khi mở ví Varial."}
                        </span>
                        {!hasPendingFund && (
                          <Button
                            type="button"
                            size="sm"
                            variant="accent"
                            disabled={quoting}
                            onClick={() => void handleRefreshQuote(false)}
                          >
                            {quoting ? "Đang cập nhật..." : "Lấy tỷ giá mới"}
                          </Button>
                        )}
                      </AlertDescription>
                    </Alert>
                  )}

                {/* Pre-Flight Checklist */}
                <div className="space-y-3 rounded-xl border border-border bg-surface p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-vpay-ink">
                      Kiểm tra trước khi ký (Pre-flight)
                    </span>
                    <button
                      type="button"
                      disabled={preflightLoading}
                      onClick={() => void loadPreflight(deal.id, wallet)}
                      className="inline-flex items-center gap-1 font-semibold text-vpay-emerald hover:underline disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${preflightLoading ? "animate-spin" : ""}`}
                      />
                      Kiểm tra lại
                    </button>
                  </div>

                  {preflight ? (
                    <div className="space-y-2">
                      {assetCode === "USDC" && (
                        <>
                          {/* 1. Buyer Trustline */}
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-low px-3 py-2">
                            <div className="flex items-center gap-2">
                              {preflight.buyer.hasTrustline &&
                              preflight.buyer.trustlineAuthorized ? (
                                <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                              ) : (
                                <XCircle className="h-4 w-4 text-vpay-danger" />
                              )}
                              <div>
                                <div className="font-semibold text-vpay-ink">
                                  Trustline USDC Circle (Người mua)
                                </div>
                                <div className="text-[11px] text-vpay-muted">
                                  Issuer:{" "}
                                  <code className="font-mono-tabular">
                                    {truncateMiddle(
                                      preflight.escrowIssuer || "",
                                      6,
                                      4
                                    )}
                                  </code>
                                  {preflight.buyer.wrongIssuerUsdcCount > 0 &&
                                    " • Phát hiện token USDC khác issuer (không hợp lệ)"}
                                </div>
                              </div>
                            </div>
                            {(!preflight.buyer.hasTrustline ||
                              !preflight.buyer.trustlineAuthorized) && (
                              <div className="flex flex-wrap items-center gap-2">
                                {preflight.buyer.exists &&
                                  BigInt(preflight.buyer.xlmSpendableStroops || "0") >=
                                    BigInt(preflight.changeTrustReserveStroops || "5000000") + 1000n && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="accent"
                                    disabled={enablingTrustline || hasPendingFund}
                                    onClick={() => void handleEnableTrustline()}
                                  >
                                    {enablingTrustline ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      "Kích hoạt USDC (+0,5 XLM dự trữ)"
                                    )}
                                  </Button>
                                )}
                                <Link
                                  href="/testnet"
                                  className="font-semibold text-vpay-emerald hover:underline"
                                >
                                  Hướng dẫn Testnet
                                </Link>
                              </div>
                            )}
                          </div>

                          {/* 2. Seller Trustline */}
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-low px-3 py-2">
                            <div className="flex items-center gap-2">
                              {preflight.seller.exists &&
                              preflight.seller.hasTrustline &&
                              preflight.seller.trustlineAuthorized &&
                              preflight.errorCode !== "TRUSTLINE_LIMIT_SELLER" ? (
                                <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                              ) : (
                                <XCircle className="h-4 w-4 text-vpay-danger" />
                              )}
                              <div>
                                <div className="font-semibold text-vpay-ink">
                                  Trustline USDC Circle (Người bán)
                                </div>
                                <div className="text-[11px] text-vpay-muted">
                                  {!preflight.seller.exists
                                    ? "Ví người bán chưa được kích hoạt trên Stellar Testnet"
                                    : preflight.errorCode === "TRUSTLINE_LIMIT_SELLER"
                                      ? `Hạn mức nhận còn lại của người bán (${formatAssetFromBaseUnits(preflight.seller.usdcReceivingRoomMinor, "USDC", { showUnit: true })}) nhỏ hơn số ký quỹ`
                                      : preflight.seller.hasTrustline &&
                                          preflight.seller.trustlineAuthorized
                                        ? "Người bán sẵn sàng nhận giải ngân USDC"
                                        : "Người bán chưa bật trustline USDC Circle — tạm khóa nạp để bảo vệ bạn"}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* 3. Buyer USDC Balance */}
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-low px-3 py-2">
                            <div className="flex items-center gap-2">
                              {preflight.errorCode !== "INSUFFICIENT_USDC" &&
                              BigInt(preflight.buyer.usdcSpendableMinor || "0") >=
                                BigInt(
                                  preflight.requiredAmountMinor ||
                                    principalMinor ||
                                    "0"
                                ) ? (
                                <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                              ) : (
                                <XCircle className="h-4 w-4 text-vpay-danger" />
                              )}
                              <div>
                                <div className="font-semibold text-vpay-ink">
                                  Số dư USDC Circle khả dụng
                                </div>
                                <div className="font-mono-tabular text-[11px] text-vpay-muted">
                                  Hiện có:{" "}
                                  {formatAssetFromBaseUnits(
                                    preflight.buyer.usdcSpendableMinor,
                                    "USDC",
                                    { showUnit: true }
                                  )}
                                </div>
                              </div>
                            </div>
                            {preflight.errorCode === "INSUFFICIENT_USDC" && (
                              <a
                                href="https://faucet.circle.com/"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-vpay-emerald hover:underline"
                              >
                                Circle Testnet Faucet
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </>
                      )}

                      {/* 4. XLM Fee & Reserve Balance */}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-low px-3 py-2">
                        <div className="flex items-center gap-2">
                          {preflight.errorCode !==
                            "INSUFFICIENT_XLM_RESERVE_OR_FEE" &&
                          preflight.errorCode !== "ACCOUNT_NOT_FOUND_BUYER" ? (
                            <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                          ) : (
                            <XCircle className="h-4 w-4 text-vpay-danger" />
                          )}
                          <div>
                            <div className="font-semibold text-vpay-ink">
                              XLM cho dự trữ &amp; phí mạng Soroban
                            </div>
                            <div className="font-mono-tabular text-[11px] text-vpay-muted">
                              {!preflight.buyer.exists ? (
                                "Ví chưa được kích hoạt trên Stellar Testnet"
                              ) : (
                                <>
                                  Khả dụng:{" "}
                                  {formatAssetFromBaseUnits(
                                    preflight.buyer.xlmSpendableStroops,
                                    "XLM",
                                    { showUnit: true }
                                  )}{" "}
                                  (Dự trữ tối thiểu:{" "}
                                  {formatAssetFromBaseUnits(
                                    preflight.buyer.xlmMinReserveStroops,
                                    "XLM",
                                    { showUnit: true }
                                  )}
                                  {preflight.requiredXlmStroops
                                    ? ` • Cần tối thiểu: ${formatAssetFromBaseUnits(preflight.requiredXlmStroops, "XLM", { showUnit: true })}`
                                    : ""}
                                  )
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        {(preflight.errorCode === "INSUFFICIENT_XLM_RESERVE_OR_FEE" ||
                          preflight.errorCode === "ACCOUNT_NOT_FOUND_BUYER") &&
                          wallet &&
                          deal.terms.network !== "PUBLIC" && (
                            <a
                              href={`https://friendbot.stellar.org/?addr=${encodeURIComponent(wallet)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-vpay-emerald hover:underline"
                            >
                              Nạp XLM Testnet (Friendbot)
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                      </div>

                      {!preflight.ok && preflight.message && (
                        <Alert variant="destructive" className="mt-2">
                          <ShieldAlert className="h-4 w-4" />
                          <AlertDescription className="text-xs">
                            {preflight.message}
                          </AlertDescription>
                        </Alert>
                      )}
                    </div>
                  ) : (
                    <p className="text-vpay-muted">
                      Đang kiểm tra trạng thái tài khoản Horizon và Soroban...
                    </p>
                  )}
                </div>

                {errorGuidance && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>{errorGuidance.title}</AlertTitle>
                    <AlertDescription className="mt-1 space-y-2 text-xs">
                      <p>{errorGuidance.message}</p>
                      <div className="flex flex-wrap gap-2">
                        {errorGuidance.recovery === "enable_trustline" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={enablingTrustline}
                            onClick={() => void handleEnableTrustline()}
                          >
                            Kích hoạt USDC Circle
                          </Button>
                        )}
                        {errorGuidance.recovery === "refresh_quote" &&
                          !hasPendingFund && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={quoting}
                              onClick={() => void handleRefreshQuote(false)}
                            >
                              Lấy tỷ giá mới
                            </Button>
                          )}
                        {errorGuidance.recovery === "reconcile" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={reconciling}
                            onClick={() => void handleReconcile()}
                          >
                            Đối soát Stellar ngay
                          </Button>
                        )}
                        {errorGuidance.recovery === "reconnect_wallet" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void session.connect(wallet).then(
                              () => setErrorGuidance(null),
                              (err) => setErrorGuidance(classifyWeb3Error(err, "Không thể kết nối đúng ví của giao dịch."))
                            )}
                          >
                            Kết nối lại ví Varial
                          </Button>
                        )}
                      </div>
                    </AlertDescription>
                  </Alert>
                )}

                {session.user?.tradingRestricted && deal.phase === "Reserved" && (
                  <Alert><AlertDescription>Tài khoản đang bị hạn chế chuẩn bị lệnh ký quỹ mới.</AlertDescription></Alert>
                )}
                <div className="flex flex-wrap gap-3 pt-1">
                  <Button
                    type="button"
                    variant="accent"
                    size="lg"
                    className="flex-1"
                    disabled={!canFund || signing || reconciling || quoting}
                    onClick={handleFund}
                  >
                    {signing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đang ký &amp; gửi lên Soroban...
                      </>
                    ) : hasPendingFund ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đang chờ Stellar xác nhận...
                      </>
                    ) : (
                      <>
                        <Lock className="h-4 w-4" />
                        Ký nạp {formatAssetFromBaseUnits(principalMinor, assetCode, { showUnit: true })}
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={reconciling || signing}
                    onClick={handleReconcile}
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${reconciling ? "animate-spin" : ""}`}
                    />
                    Đối soát Stellar
                  </Button>
                </div>

                {deal.phase === "Reserved" && !hasPendingFund && (
                  <div className="border-t border-border pt-3 text-right">
                    <button
                      type="button"
                      disabled={leaving || signing}
                      onClick={handleLeave}
                      className="text-xs font-semibold text-vpay-muted hover:text-vpay-danger hover:underline"
                    >
                      {leaving
                        ? "Đang hủy giữ chỗ..."
                        : "Hủy giữ chỗ và rời giao dịch"}
                    </button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* 3-Line Separation Summary Sidebar */}
          <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-5">
            <Card className="rounded-xl shadow-elevated">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="text-base">
                  Tóm tắt hợp đồng #{deal.id}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-4 text-xs">
                <div>
                  <p className="text-sm font-semibold text-vpay-ink">
                    {deal.terms.title}
                  </p>
                  <p className="mt-1 text-vpay-muted">
                    Người bán:{" "}
                    <code className="font-mono-tabular">
                      {truncateMiddle(deal.seller, 6, 4)}
                    </code>
                  </p>
                  <p className="mt-0.5 text-vpay-muted">
                    Ví của bạn:{" "}
                    <code className="font-mono-tabular">
                      {wallet ? truncateMiddle(wallet, 6, 4) : "—"}
                    </code>
                  </p>
                </div>

                <Separator />

                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between">
                    <span className="font-semibold text-vpay-ink">
                      Số tiền ký quỹ
                    </span>
                    <span className="font-mono-tabular text-base font-bold text-vpay-ink">
                      {quoteMissingOrExpired && !hasPendingFund
                        ? "Chờ báo giá"
                        : formatAssetFromBaseUnits(principalMinor, assetCode, { showUnit: true })}
                    </span>
                  </div>

                  {vndInfo.vndAmount && (
                    <div className="flex items-baseline justify-between">
                      <span className="text-vpay-muted">
                        {isVndQuoted ? "Giá niêm yết (VND)" : "Quy đổi VND tham khảo"}
                      </span>
                      <span className="font-mono-tabular font-semibold text-vpay-ink">
                        {formatVndInteger(vndInfo.vndAmount)}
                      </span>
                    </div>
                  )}
                  {activeQuote && !quoteCountdown.expired && (
                    <div className="rounded-lg bg-surface-low px-2.5 py-1.5 text-[11px] text-vpay-muted">
                      <p>Tỷ giá: 1 USDC = {activeQuote.fxRateDisplay} ₫</p>
                      <p>Chênh lệch đã tính vào số USDC: {(activeQuote.spreadBps / 100).toLocaleString("vi-VN")}%</p>
                      {activeQuote.sources?.length > 0 && (
                        <p>Nguồn tỷ giá: {activeQuote.sources.map((s) => s.name).join(", ")}</p>
                      )}
                      <p>Hiệu lực đến {formatUnixTimestampVi(activeQuote.expiresAt)}</p>
                    </div>
                  )}

                  <div className="flex items-baseline justify-between">
                    <span className="text-vpay-muted">
                      Phí mạng Stellar ước tính
                    </span>
                    <span className="font-mono-tabular font-semibold text-vpay-ink">
                      ~
                      {formatAssetFromBaseUnits(estimatedFeeStroops, "XLM", {
                        showUnit: true,
                      })}
                    </span>
                  </div>

                  <div className="flex justify-between">
                    <span className="text-vpay-muted">Phí nền tảng VPay</span>
                    <span className="font-mono-tabular font-semibold text-vpay-emerald">
                      0 {assetCode} (0%)
                    </span>
                  </div>
                </div>

                <Separator />

                <div className="space-y-1.5 rounded-xl bg-surface-low p-3 text-[11px] text-vpay-muted">
                  <div className="flex justify-between">
                    <span>Hậu kiểm</span>
                    <span className="font-semibold text-vpay-ink">
                      {formatDurationVi(deal.terms.inspection)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Hạn gửi hàng</span>
                    <span className="font-semibold text-vpay-ink">
                      {formatDurationVi(deal.terms.ship_window)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 pt-1 font-semibold text-vpay-ink">
                    <ShieldCheck className="h-3.5 w-3.5 text-vpay-emerald" />
                    Cam kết điều khoản v{deal.version}
                  </div>
                  <p>{deal.terms.commitments}</p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
