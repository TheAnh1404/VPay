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
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { TechDetails } from "@/components/shared/TechDetails";
import { useSession } from "@/components/live/session";
import { errorMessage } from "@/lib/errors";
import { TERMS } from "@/lib/terminology";
import { walletForDeal } from "@/lib/wallet";
import {
  classifyWeb3Error,
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
  getLiveLabel,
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
import {
  ESTIMATED_NETWORK_FEE_STROOPS,
  fundingState,
} from "@/components/features/checkout/checkout-helpers";
import { BuyerProgressStepper } from "@/components/features/checkout/BuyerProgressStepper";

interface CheckoutSelectClientProps {
  txId: string;
}

const POLL_BACKOFF_MS = [2000, 3000, 5000, 8000, 10000, 10000, 7000];

export function CheckoutSelectClient({ txId }: CheckoutSelectClientProps) {
  const router = useRouter();
  const session = useSession();
  const { pushToast } = useToast();
  const signedIn = Boolean(session.user);

  const [deal, setDeal] = useState<LiveOrder | null>(null);
  const wallet = walletForDeal(session.user, deal);

  const [preflight, setPreflight] = useState<PreflightResult | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightError, setPreflightError] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusCode, setStatusCode] = useState<number | null>(null);

  const [signing, setSigning] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [enablingTrustline, setEnablingTrustline] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [switchingWallet, setSwitchingWallet] = useState(false);
  const [switchWalletError, setSwitchWalletError] = useState<string | null>(null);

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
  const errorAlertRef = useRef<HTMLDivElement | null>(null);
  const fundSectionRef = useRef<HTMLDivElement | null>(null);
  const hadPreflightBlockRef = useRef(false);

  const loadPreflight = useCallback(
    async (id: string, walletAddress?: string) => {
      setPreflightLoading(true);
      setPreflightError(null);
      try {
        const pf = await escrowService.getPreflight(id, walletAddress);
        setPreflight(pf);
        return pf;
      } catch (err) {
        setPreflight(null);
        setPreflightError(
          errorMessage(
            err,
            "Không thể kiểm tra điều kiện ví và số dư. Vui lòng thử lại."
          )
        );
        return null;
      } finally {
        setPreflightLoading(false);
      }
    },
    []
  );

  const loadDeal = useCallback(async () => {
    if (!signedIn) return;
    setLoading(true);
    setLoadError(null);
    setStatusCode(null);
    try {
      const data = await escrowService.getDeal(txId);
      setDeal(data);
      const resolvedWallet = walletForDeal(session.user, data);
      if (
        ["Reserved", "Processing"].includes(data.phase) &&
        resolvedWallet &&
        resolvedWallet === data.buyer
      ) {
        void loadPreflight(data.id, resolvedWallet);
      } else {
        setPreflight(null);
        setPreflightError(null);
      }
    } catch (err) {
      setDeal(null);
      if (err instanceof ApiFailure) {
        setStatusCode(err.status);
      }
      setLoadError(
        errorMessage(err, "Không tải được thông tin giao dịch.")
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

  useEffect(() => {
    if (errorGuidance) {
      errorAlertRef.current?.focus();
    }
  }, [errorGuidance]);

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
            classifyWeb3Error(err, "Không thể cập nhật tỷ giá quy đổi mới.")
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
        classifyWeb3Error(err, "Chưa thể kiểm tra xác nhận giao dịch.")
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
      pushToast({
        tone: "emerald",
        title: "Đã bật nhận USDC cho ví",
        description: "Đang kiểm tra lại điều kiện số dư.",
      });
      await new Promise((r) => setTimeout(r, 1500));
      await loadPreflight(deal.id, wallet);
    } catch (err) {
      setErrorGuidance(
        classifyWeb3Error(err, "Không thể kích hoạt nhận USDC cho ví.")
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
        classifyWeb3Error(err, "Không thể ký hoặc gửi giao dịch ký quỹ.")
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
      setLeaveDialogOpen(false);
      pushToast({
        tone: "default",
        title: "Đã hủy giữ chỗ giao dịch",
        description: `Bạn đã rời khỏi giao dịch #${deal.id}.`,
      });
      router.push(VPAY_ROUTES.APP_TRANSACTIONS());
    } catch (err) {
      setLeaveDialogOpen(false);
      setErrorGuidance(
        classifyWeb3Error(err, "Không thể hủy giữ chỗ giao dịch.")
      );
    } finally {
      setLeaving(false);
    }
  };

  const handleSwitchWallet = async (expectedAddress?: string | null) => {
    setSwitchWalletError(null);
    setSwitchingWallet(true);
    try {
      const connectedAddress = await session.connect(
        expectedAddress ?? undefined,
        { forcePrompt: true }
      );
      pushToast({
        tone: "emerald",
        title: "Đã chuyển ví Varial",
        description: `Đang dùng ví ${truncateMiddle(connectedAddress, 6, 4)}.`,
      });
      await loadDeal();
    } catch (err) {
      setSwitchWalletError(
        errorMessage(
          err,
          "Không thể chuyển sang ví khác trong Varial. Hãy kiểm tra tiện ích ví và thử lại."
        )
      );
    } finally {
      setSwitchingWallet(false);
    }
  };

  const preflightPassed = preflight ? preflight.ok : false;
  useEffect(() => {
    if (preflight && !preflight.ok) {
      hadPreflightBlockRef.current = true;
    } else if (preflightPassed && hadPreflightBlockRef.current) {
      hadPreflightBlockRef.current = false;
      fundSectionRef.current?.focus();
    }
  }, [preflight, preflightPassed]);

  // Prevent loading flicker for signed-out users
  if (session.user === undefined) {
    return session.error ? (
      <StateDisplay
        variant="error"
        description={session.error}
        onAction={() => void session.load()}
      />
    ) : (
      <StateDisplay variant="loading" />
    );
  }

  if (!session.user) {
    return null;
  }

  if (loading) {
    return <StateDisplay variant="loading" />;
  }

  const linkedWallets = session.user.wallets?.length
    ? session.user.wallets
    : session.user.address
      ? [session.user.address]
      : [];

  if (loadError || !deal) {
    if (statusCode === 403) {
      return (
        <div className="mx-auto max-w-2xl space-y-4">
          <StateDisplay
            variant="403"
            title="Ví hiện tại chưa khớp với giao dịch này"
            description="Phiên đăng nhập hoặc ví đang chọn không thuộc quyền mua của đơn đã giữ chỗ. Hãy chuyển sang ví Varial đã dùng để nhận lời mời."
          />

          <Card className="rounded-xl border-border">
            <CardContent className="space-y-4 p-5 text-xs">
              <div className="rounded-lg border border-border bg-surface-low p-3 leading-relaxed text-vpay-muted">
                <p className="font-semibold text-vpay-ink">
                  Điều gì sẽ xảy ra khi bấm Chuyển ví?
                </p>
                <p className="mt-1">
                  Cửa sổ <strong>{TERMS.VARIAL_WALLET}</strong> sẽ mở ra để bạn
                  chọn đúng địa chỉ ví đã giữ chỗ giao dịch này và ký xác nhận
                  quyền truy cập (miễn phí).
                </p>
                {linkedWallets.length > 0 && (
                  <p className="mt-1.5">
                    Ví hiện liên kết trên tài khoản:{" "}
                    <span className="font-mono-tabular font-semibold text-vpay-ink">
                      {linkedWallets
                        .map((addr) => truncateMiddle(addr, 6, 4))
                        .join(", ")}
                    </span>
                  </p>
                )}
              </div>

              {switchWalletError && (
                <Alert variant="destructive" role="alert">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription className="text-xs">
                    {switchWalletError}
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap gap-2.5">
                <Button
                  type="button"
                  variant="accent"
                  disabled={switchingWallet}
                  onClick={() => void handleSwitchWallet(null)}
                  className="min-h-10"
                >
                  {switchingWallet ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Đang mở ví Varial...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-4 w-4" />
                      Chuyển ví
                    </>
                  )}
                </Button>
                <Button variant="outline" asChild className="min-h-10">
                  <Link href={VPAY_ROUTES.JOIN_ROOT}>Nhập mã mời</Link>
                </Button>
                <Button variant="ghost" asChild className="min-h-10">
                  <Link href={VPAY_ROUTES.APP_TRANSACTIONS()}>
                    Về danh sách giao dịch
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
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
  const canShowPayment =
    isBuyer &&
    !alreadyFunded &&
    (deal.phase === "Reserved" || deal.phase === "Processing");

  const quoteMissingOrExpired =
    isVndQuoted && (!activeQuote || quoteCountdown.expired);

  const canFund =
    isBuyer &&
    !session.user.tradingRestricted &&
    deal.phase === "Reserved" &&
    !hasPendingFund &&
    !reservationCountdown.expired &&
    !quoteMissingOrExpired &&
    quoteReconfirmed &&
    preflightPassed;

  const latestFundReceipt = [...deal.receipts]
    .reverse()
    .find((r) => r.action === "fund");
  const estimatedFeeStroops =
    preflight?.estimatedFeeStroops || ESTIMATED_NETWORK_FEE_STROOPS;

  const stepperIndex: 1 | 2 | 3 = alreadyFunded
    ? 3
    : canFund || hasPendingFund || signing
      ? 2
      : 1;

  const isWalletConnectedOk = Boolean(wallet && (!preflight || preflight.buyer.exists));
  const isTrustlineOk = Boolean(
    preflight &&
      preflight.buyer.hasTrustline &&
      preflight.buyer.trustlineAuthorized
  );
  const isBalanceOk = Boolean(
    preflight &&
      preflight.errorCode !== "INSUFFICIENT_USDC" &&
      (assetCode !== "USDC" ||
        BigInt(preflight.buyer.usdcSpendableMinor || "0") >=
          BigInt(preflight.requiredAmountMinor || principalMinor || "0"))
  );
  const isXlmFeeOk = Boolean(
    preflight &&
      preflight.errorCode !== "INSUFFICIENT_XLM_RESERVE_OR_FEE" &&
      preflight.errorCode !== "ACCOUNT_NOT_FOUND_BUYER"
  );

  return (
    <div className="space-y-6">
      {(canShowPayment || alreadyFunded) && (
        <BuyerProgressStepper currentStepIndex={stepperIndex} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-lowest p-4 shadow-card">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs font-medium">
          <Button
            variant="ghost"
            size="sm"
            asChild
            className="h-auto min-h-9 max-w-full whitespace-normal px-2 py-1 text-left"
          >
            <Link
              href={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}
              title={`Chi tiết giao dịch #${deal.id}`}
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Chi tiết giao dịch #{truncateMiddle(deal.id, 6, 4)}</span>
            </Link>
          </Button>
          <span className="text-vpay-muted" aria-hidden="true">
            /
          </span>
          <Badge variant="accent">Thanh toán ký quỹ {assetCode}</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={deal.phase} />
        </div>
      </div>

      {!isBuyer && (
        <div className="mx-auto max-w-2xl space-y-4">
          <StateDisplay
            variant="403"
            title="Ví hiện tại không phải Người mua giữ chỗ đơn này"
            description={`Giao dịch #${truncateMiddle(deal.id, 8, 6)} đang giữ chỗ cho ví ${deal.buyer ? truncateMiddle(deal.buyer, 6, 4) : "chưa xác định"}.`}
          />
          <Card className="rounded-xl border-border">
            <CardContent className="space-y-4 p-5 text-xs">
              <div className="rounded-lg border border-border bg-surface-low p-3 leading-relaxed text-vpay-muted">
                <p className="font-semibold text-vpay-ink">
                  Điều gì sẽ xảy ra khi bấm Chuyển ví?
                </p>
                <p className="mt-1">
                  Cửa sổ <strong>{TERMS.VARIAL_WALLET}</strong> sẽ mở ra để bạn
                  chuyển sang ví{" "}
                  <code className="font-mono-tabular font-semibold text-vpay-ink">
                    {deal.buyer ? truncateMiddle(deal.buyer, 6, 4) : "người mua"}
                  </code>{" "}
                  và ký xác nhận quyền sử dụng ví (miễn phí).
                </p>
              </div>

              {switchWalletError && (
                <Alert variant="destructive" role="alert">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription className="text-xs">
                    {switchWalletError}
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap gap-2.5">
                <Button
                  type="button"
                  variant="accent"
                  disabled={switchingWallet}
                  onClick={() => void handleSwitchWallet(deal.buyer)}
                  className="min-h-10"
                >
                  {switchingWallet ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Đang mở ví Varial...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-4 w-4" />
                      Chuyển ví
                    </>
                  )}
                </Button>
                <Button variant="outline" asChild className="min-h-10">
                  <Link href={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}>
                    Xem chi tiết giao dịch
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {isBuyer && alreadyFunded && (
        <Alert variant="emerald" className="rounded-xl p-5">
          <CheckCircle2 className="h-5 w-5" />
          <AlertTitle className="text-base">
            Khoản ký quỹ {assetCode} đã được xác nhận thành công
          </AlertTitle>
          <AlertDescription className="mt-2 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span>
              Trạng thái hiện tại:{" "}
              <strong>{getLiveLabel(deal.phase)}</strong>. Bạn có thể xem biên
              nhận hoàn tất hoặc theo dõi vận chuyển.
            </span>
            <Button variant="emerald" size="sm" asChild className="min-h-9">
              <Link href={VPAY_ROUTES.CHECKOUT_SUCCESS(deal.id)}>
                Xem biên nhận thành công
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {isBuyer && !alreadyFunded && !canShowPayment && (
        <StateDisplay
          variant="expired"
          title={
            deal.phase === "Cancelled"
              ? "Giao dịch đã hủy"
              : "Đơn cần được giữ chỗ để thanh toán"
          }
          description="Xem chi tiết giao dịch để kiểm tra trạng thái hiện tại."
          actionLabel="Về chi tiết giao dịch"
          actionHref={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}
        />
      )}

      {canShowPayment && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="min-w-0 space-y-6 lg:col-span-7">
            <Card className="rounded-xl">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <WalletCards
                    className="h-4 w-4 text-vpay-emerald"
                    aria-hidden="true"
                  />
                  {assetCode === "USDC"
                    ? "Thanh toán ký quỹ bằng USDC"
                    : "Thanh toán ký quỹ bằng XLM"}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5 pt-5">
                {/* Active Wallet Summary */}
                <div className="space-y-2.5 rounded-xl border border-border bg-surface-low/60 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-vpay-ink">
                      Ví đang dùng để ký quỹ
                    </span>
                    <Badge variant="emerald" className="font-mono-tabular">
                      {wallet ? truncateMiddle(wallet, 6, 4) : "Chưa chọn"}
                    </Badge>
                  </div>
                  {session.user.email && linkedWallets.length > 0 && (
                    <div className="space-y-1 text-[11px] text-vpay-muted">
                      <p>
                        Các ví đã liên kết trên tài khoản:{" "}
                        {linkedWallets.map((addr) => (
                          <span
                            key={addr}
                            className="mr-1.5 inline-flex items-center gap-1 rounded border border-border bg-surface-lowest px-1.5 py-0.5 font-mono-tabular text-vpay-ink"
                          >
                            {truncateMiddle(addr, 5, 4)}
                            {addr === deal.buyer && (
                              <span className="font-sans font-semibold text-vpay-emerald">
                                (Giữ chỗ đơn này)
                              </span>
                            )}
                          </span>
                        ))}
                      </p>
                    </div>
                  )}
                  <p className="text-[11px] text-vpay-muted">
                    Đơn này đang giữ chỗ cho ví trên. Khi bạn bấm nút thanh
                    toán, cửa sổ {TERMS.VARIAL_WALLET} sẽ hiển thị đúng giao
                    dịch này để bạn xác nhận. Nếu muốn dùng ví khác, hãy bấm Hủy
                    giữ chỗ bên dưới rồi chọn lại ví ở lời mời.
                  </p>
                </div>

                {/* Reservation & Quote Timers */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-border bg-surface-low p-4">
                    <div className="flex items-center justify-between text-xs font-medium text-vpay-muted">
                      <span>Thời hạn giữ chỗ</span>
                      <Clock
                        className="h-3.5 w-3.5 text-vpay-emerald"
                        aria-hidden="true"
                      />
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
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-vpay-muted">
                        <span>Hiệu lực tỷ giá VND → USDC</span>
                        <Badge
                          variant={
                            activeQuote && !quoteCountdown.expired
                              ? "emerald"
                              : "warning"
                          }
                        >
                          {activeQuote && !quoteCountdown.expired
                            ? "Đang khóa tỷ giá"
                            : "Hết hạn"}
                        </Badge>
                      </div>
                      <div className="mt-1 font-mono-tabular text-2xl font-bold text-vpay-ink">
                        {activeQuote ? quoteCountdown.label : "—"}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-vpay-muted">
                        <span>
                          {activeQuote
                            ? `1 USDC = ${activeQuote.fxRateDisplay} ₫`
                            : "Chưa khóa tỷ giá"}
                        </span>
                        {!hasPendingFund && !reservationCountdown.expired && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={quoting}
                            onClick={() => void handleRefreshQuote(false)}
                            className="min-h-9"
                          >
                            {quoting ? "Đang cập nhật..." : "Lấy tỷ giá mới"}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Quote Re-confirmation notice when rate changed */}
                {!quoteReconfirmed && activeQuote && (
                  <Alert variant="warning">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>
                      Số USDC quy đổi đã cập nhật theo tỷ giá mới
                    </AlertTitle>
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
                        (giá niêm yết {formatVndInteger(activeQuote.priceVnd)}).
                      </p>
                      <div className="flex min-h-9 items-center gap-2.5">
                        <Checkbox
                          id="reconfirm-quote"
                          checked={quoteReconfirmed}
                          onCheckedChange={(v) =>
                            setQuoteReconfirmed(Boolean(v))
                          }
                        />
                        <Label
                          htmlFor="reconfirm-quote"
                          className="flex min-h-9 cursor-pointer items-center text-xs font-semibold"
                        >
                          Tôi đồng ý ký quỹ số USDC mới này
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
                        ? "Đã chuẩn bị lệnh ký quỹ — Đang chờ bạn xác nhận trên ví"
                        : "Đang chờ mạng Stellar xác nhận giao dịch ký quỹ"}
                    </AlertTitle>
                    <AlertDescription className="mt-1 space-y-2 text-xs">
                      <p>
                        {latestFundReceipt?.status === "Prepared"
                          ? "Nút thanh toán đang tạm khóa để tránh trừ tiền 2 lần. Nếu bạn đã đóng ví Varial mà chưa ký, hãy chờ hết hạn lệnh hoặc bấm Kiểm tra lại trạng thái."
                          : "Nút thanh toán được khóa tự động để tránh nạp trùng. Hệ thống đang tự động kiểm tra xác nhận hoàn tất."}
                      </p>
                      {(submittedHash || latestFundReceipt?.hash) && (
                        <StellarTxBadge
                          hash={submittedHash || latestFundReceipt!.hash}
                          label="Mã giao dịch"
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
                      Nếu bạn đã ký xác nhận trước đó, hãy bấm Kiểm tra lại
                      trạng thái. Nếu chưa ký, giữ chỗ sẽ tự động được giải
                      phóng.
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
                          ? "Tỷ giá quy đổi đã hết hạn"
                          : "Cần khóa tỷ giá VND → USDC trước khi ký"}
                      </AlertTitle>
                      <AlertDescription className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>
                          {hasPendingFund
                            ? "Đang có giao dịch chờ xác nhận — hãy kiểm tra lại trạng thái trước khi lấy tỷ giá mới."
                            : "Lấy tỷ giá mới để chốt chính xác số USDC trước khi mở ví Varial."}
                        </span>
                        {!hasPendingFund && (
                          <Button
                            type="button"
                            size="sm"
                            variant="accent"
                            disabled={quoting}
                            onClick={() => void handleRefreshQuote(false)}
                            className="min-h-9"
                          >
                            {quoting ? "Đang cập nhật..." : "Lấy tỷ giá mới"}
                          </Button>
                        )}
                      </AlertDescription>
                    </Alert>
                  )}

                {/* 4-Item Wallet & Balance Checklist */}
                <div className="space-y-3 rounded-xl border border-border bg-surface p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-vpay-ink">
                      Kiểm tra điều kiện ví trước khi ký
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={preflightLoading}
                      onClick={() => void loadPreflight(deal.id, wallet)}
                      className="min-h-9 text-vpay-emerald"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${preflightLoading ? "animate-spin" : ""}`}
                        aria-hidden="true"
                      />
                      Kiểm tra lại
                    </Button>
                  </div>

                  {preflightLoading && !preflight ? (
                    <div
                      role="status"
                      className="flex items-center gap-2 rounded-lg bg-surface-low px-3 py-3 text-vpay-muted"
                    >
                      <Loader2
                        className="h-4 w-4 animate-spin text-vpay-emerald"
                        aria-hidden="true"
                      />
                      <span>Đang kiểm tra ví và số dư khả dụng...</span>
                    </div>
                  ) : preflightError ? (
                    <Alert variant="destructive" role="alert">
                      <AlertCircle className="h-4 w-4" />
                      <AlertTitle>Không thể kiểm tra điều kiện ví</AlertTitle>
                      <AlertDescription className="mt-1.5 space-y-2.5 text-xs">
                        <p>{preflightError}</p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={preflightLoading}
                          onClick={() => void loadPreflight(deal.id, wallet)}
                          className="min-h-9 bg-surface-lowest"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Thử kiểm tra lại
                        </Button>
                      </AlertDescription>
                    </Alert>
                  ) : preflight ? (
                    <div className="space-y-2.5">
                      {/* 1. Ví đã kết nối */}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-low px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          {isWalletConnectedOk ? (
                            <CheckCircle2
                              className="h-4 w-4 shrink-0 text-vpay-emerald"
                              aria-hidden="true"
                            />
                          ) : (
                            <XCircle
                              className="h-4 w-4 shrink-0 text-vpay-danger"
                              aria-hidden="true"
                            />
                          )}
                          <div>
                            <div className="font-semibold text-vpay-ink">
                              1. Ví đã kết nối
                            </div>
                            <div className="text-[11px] text-vpay-muted">
                              {!preflight.buyer.exists
                                ? `Ví ${truncateMiddle(wallet || "", 6, 4)} chưa được kích hoạt trên mạng Stellar`
                                : `Đã kết nối ví ${truncateMiddle(wallet || "", 6, 4)}`}
                            </div>
                          </div>
                        </div>
                        {!preflight.buyer.exists &&
                          wallet &&
                          deal.terms.network !== "PUBLIC" && (
                            <Button
                              variant="accent"
                              size="sm"
                              asChild
                              className="min-h-9"
                            >
                              <a
                                href={`https://friendbot.stellar.org/?addr=${encodeURIComponent(wallet)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                Kích hoạt ví Testnet
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            </Button>
                          )}
                      </div>

                      {assetCode === "USDC" && (
                        <>
                          {/* 2. Có trustline USDC */}
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-low px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              {isTrustlineOk ? (
                                <CheckCircle2
                                  className="h-4 w-4 shrink-0 text-vpay-emerald"
                                  aria-hidden="true"
                                />
                              ) : (
                                <XCircle
                                  className="h-4 w-4 shrink-0 text-vpay-danger"
                                  aria-hidden="true"
                                />
                              )}
                              <div>
                                <div className="font-semibold text-vpay-ink">
                                  2. Có trustline USDC (Ví sẵn sàng nhận USDC)
                                </div>
                                <div className="text-[11px] text-vpay-muted">
                                  {isTrustlineOk
                                    ? "Ví của bạn đã bật nhận USDC chuẩn."
                                    : "Cần bật nhận USDC 1 lần trên ví (+0,5 XLM dự trữ có thể hoàn lại)."}
                                  {preflight.buyer.wrongIssuerUsdcCount > 0 &&
                                    " Phát hiện token USDC khác loại không dùng được cho ký quỹ này."}
                                </div>
                              </div>
                            </div>
                            {!isTrustlineOk && (
                              <div className="flex flex-wrap items-center gap-2">
                                {preflight.buyer.exists &&
                                BigInt(preflight.buyer.xlmSpendableStroops || "0") >=
                                  BigInt(
                                    preflight.changeTrustReserveStroops ||
                                      "5000000"
                                  ) +
                                    1000n ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="accent"
                                    disabled={enablingTrustline || hasPendingFund}
                                    onClick={() => void handleEnableTrustline()}
                                    className="min-h-9"
                                  >
                                    {enablingTrustline ? (
                                      <>
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        Đang bật USDC...
                                      </>
                                    ) : (
                                      "Bật nhận USDC ngay"
                                    )}
                                  </Button>
                                ) : (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    asChild
                                    className="min-h-9"
                                  >
                                    <Link href={VPAY_ROUTES.TESTNET}>
                                      Hướng dẫn nạp XLM &amp; bật USDC
                                    </Link>
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Seller readiness notice when blocked */}
                          {(!preflight.seller.exists ||
                            !preflight.seller.hasTrustline ||
                            !preflight.seller.trustlineAuthorized ||
                            preflight.errorCode === "TRUSTLINE_LIMIT_SELLER") && (
                            <Alert variant="warning">
                              <ShieldAlert className="h-4 w-4" />
                              <AlertDescription className="text-xs">
                                {!preflight.seller.exists
                                  ? "Ví người bán chưa được kích hoạt trên mạng Stellar — tạm khóa thanh toán để bảo vệ bạn."
                                  : preflight.errorCode === "TRUSTLINE_LIMIT_SELLER"
                                    ? `Hạn mức nhận USDC của người bán (${formatAssetFromBaseUnits(preflight.seller.usdcReceivingRoomMinor, "USDC", { showUnit: true })}) đang nhỏ hơn giá trị đơn.`
                                    : "Ví người bán chưa bật nhận USDC — tạm khóa thanh toán để tránh kẹt giải ngân."}
                              </AlertDescription>
                            </Alert>
                          )}

                          {/* 3. Đủ số dư USDC */}
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-low px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              {isBalanceOk ? (
                                <CheckCircle2
                                  className="h-4 w-4 shrink-0 text-vpay-emerald"
                                  aria-hidden="true"
                                />
                              ) : (
                                <XCircle
                                  className="h-4 w-4 shrink-0 text-vpay-danger"
                                  aria-hidden="true"
                                />
                              )}
                              <div>
                                <div className="font-semibold text-vpay-ink">
                                  3. Đủ số dư USDC
                                </div>
                                <div className="font-mono-tabular text-[11px] text-vpay-muted">
                                  Khả dụng:{" "}
                                  {formatAssetFromBaseUnits(
                                    preflight.buyer.usdcSpendableMinor,
                                    "USDC",
                                    { showUnit: true }
                                  )}
                                  {" • "}Cần:{" "}
                                  {formatAssetFromBaseUnits(
                                    preflight.requiredAmountMinor ||
                                      principalMinor ||
                                      "0",
                                    "USDC",
                                    { showUnit: true }
                                  )}
                                </div>
                              </div>
                            </div>
                            {!isBalanceOk && (
                              <Button
                                variant="outline"
                                size="sm"
                                asChild
                                className="min-h-9"
                              >
                                <Link href={VPAY_ROUTES.TESTNET}>
                                  Nạp USDC thử nghiệm
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </Link>
                              </Button>
                            )}
                          </div>
                        </>
                      )}

                      {/* 4. Đủ XLM phí mạng */}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-low px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          {isXlmFeeOk ? (
                            <CheckCircle2
                              className="h-4 w-4 shrink-0 text-vpay-emerald"
                              aria-hidden="true"
                            />
                          ) : (
                            <XCircle
                              className="h-4 w-4 shrink-0 text-vpay-danger"
                              aria-hidden="true"
                            />
                          )}
                          <div>
                            <div className="font-semibold text-vpay-ink">
                              {assetCode === "USDC" ? "4." : "2."} Đủ XLM phí
                              mạng
                            </div>
                            <div className="font-mono-tabular text-[11px] text-vpay-muted">
                              {!preflight.buyer.exists ? (
                                "Ví chưa có XLM kích hoạt"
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
                        {!isXlmFeeOk &&
                          wallet &&
                          deal.terms.network !== "PUBLIC" && (
                            <Button
                              variant="accent"
                              size="sm"
                              asChild
                              className="min-h-9"
                            >
                              <a
                                href={`https://friendbot.stellar.org/?addr=${encodeURIComponent(wallet)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                Nạp XLM miễn phí
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            </Button>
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
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-low px-3 py-3">
                      <span className="text-vpay-muted">
                        Chưa có dữ liệu kiểm tra điều kiện ví.
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void loadPreflight(deal.id, wallet)}
                        className="min-h-9"
                      >
                        Kiểm tra ngay
                      </Button>
                    </div>
                  )}

                  <TechDetails summary="Chi tiết kỹ thuật">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span>Phiên bản / Revision:</span>
                      <code className="font-mono-tabular text-vpay-ink">
                        v{deal.version} • rev {deal.revision}
                      </code>
                    </div>
                    {preflight?.escrowIssuer && (
                      <div className="flex flex-wrap justify-between gap-2">
                        <span>USDC Issuer:</span>
                        <code className="font-mono-tabular break-all text-vpay-ink">
                          {preflight.escrowIssuer}
                        </code>
                      </div>
                    )}
                    {(preflight?.contractId || deal.contract) && (
                      <div className="flex flex-wrap justify-between gap-2">
                        <span>Contract ID:</span>
                        <code className="font-mono-tabular break-all text-vpay-ink">
                          {preflight?.contractId || deal.contract}
                        </code>
                      </div>
                    )}
                  </TechDetails>
                </div>

                {errorGuidance && (
                  <div
                    ref={errorAlertRef}
                    tabIndex={-1}
                    className="focus:outline-none"
                  >
                    <Alert variant="destructive" role="alert">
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
                              className="min-h-9 bg-surface-lowest"
                            >
                              Bật nhận USDC ngay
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
                                className="min-h-9 bg-surface-lowest"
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
                              className="min-h-9 bg-surface-lowest"
                            >
                              Kiểm tra trạng thái ngay
                            </Button>
                          )}
                          {errorGuidance.recovery === "reconnect_wallet" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={switchingWallet}
                              onClick={() => void handleSwitchWallet(wallet)}
                              className="min-h-9 bg-surface-lowest"
                            >
                              Chuyển / Kết nối lại ví Varial
                            </Button>
                          )}
                        </div>
                      </AlertDescription>
                    </Alert>
                  </div>
                )}

                {session.user.tradingRestricted && deal.phase === "Reserved" && (
                  <Alert variant="warning">
                    <AlertDescription className="text-xs">
                      Tài khoản hiện đang bị hạn chế thực hiện giao dịch ký quỹ
                      mới.
                    </AlertDescription>
                  </Alert>
                )}

                {/* Short explainer before Varial popup */}
                <div
                  ref={fundSectionRef}
                  tabIndex={-1}
                  className="space-y-3 rounded-xl border border-vpay-emerald/25 bg-vpay-emerald/5 p-3.5 text-xs focus:outline-none"
                >
                  <p className="font-semibold text-vpay-ink">
                    Điều gì sẽ xảy ra khi bạn bấm Ký quỹ?
                  </p>
                  <p className="leading-relaxed text-vpay-muted">
                    Cửa sổ <strong>{TERMS.VARIAL_WALLET}</strong> sẽ mở ra để
                    bạn xem lại số tiền{" "}
                    <strong className="font-mono-tabular text-vpay-ink">
                      {formatAssetFromBaseUnits(principalMinor, assetCode, {
                        showUnit: true,
                      })}
                    </strong>{" "}
                    và bấm Xác nhận. Tiền được khóa độc lập — người bán chỉ nhận
                    được sau khi bạn nhận và kiểm tra hàng.
                  </p>
                </div>

                <div className="flex flex-wrap gap-3 pt-1">
                  <Button
                    type="button"
                    variant="accent"
                    size="lg"
                    className="min-h-11 flex-1"
                    disabled={!canFund || signing || reconciling || quoting}
                    onClick={handleFund}
                  >
                    {signing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đang xác nhận trên ví...
                      </>
                    ) : hasPendingFund ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đang chờ xác nhận hoàn tất...
                      </>
                    ) : (
                      <>
                        <Lock className="h-4 w-4" />
                        Ký quỹ{" "}
                        {formatAssetFromBaseUnits(principalMinor, assetCode, {
                          showUnit: true,
                        })}
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    className="min-h-11"
                    disabled={reconciling || signing}
                    onClick={handleReconcile}
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${reconciling ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    Kiểm tra trạng thái
                  </Button>
                </div>

                {deal.phase === "Reserved" && !hasPendingFund && (
                  <div className="flex justify-end border-t border-border pt-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={leaving || signing}
                      onClick={() => setLeaveDialogOpen(true)}
                      className="min-h-9 text-vpay-muted hover:text-vpay-danger"
                    >
                      Hủy giữ chỗ và rời giao dịch
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Summary Sidebar */}
          <div className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:col-span-5">
            <Card className="rounded-xl shadow-elevated">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle title={`#${deal.id}`} className="text-base">
                  Tóm tắt giao dịch #{truncateMiddle(deal.id, 8, 6)}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-4 text-xs">
                <div>
                  <p className="text-sm font-semibold text-vpay-ink">
                    {deal.terms.title}
                  </p>
                  <p className="mt-1 text-vpay-muted">
                    Ví người bán:{" "}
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
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold text-vpay-ink">
                      Số tiền ký quỹ
                    </span>
                    <span className="font-mono-tabular text-base font-bold text-vpay-ink">
                      {quoteMissingOrExpired && !hasPendingFund
                        ? "Chờ tỷ giá mới"
                        : formatAssetFromBaseUnits(principalMinor, assetCode, {
                            showUnit: true,
                          })}
                    </span>
                  </div>

                  {vndInfo.vndAmount && (
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-vpay-muted">
                        <span>
                          {isVndQuoted
                            ? "Giá trị VND"
                            : "Quy đổi VND tham khảo"}
                        </span>
                        <Badge
                          variant={isVndQuoted ? "emerald" : "secondary"}
                          className="px-1.5 py-0 text-[10px]"
                        >
                          {isVndQuoted ? "Đã khóa" : "Tham khảo"}
                        </Badge>
                      </span>
                      <span className="font-mono-tabular font-semibold text-vpay-ink">
                        {isVndQuoted
                          ? formatVndInteger(vndInfo.vndAmount)
                          : `≈ ${formatVndInteger(vndInfo.vndAmount)}`}
                      </span>
                    </div>
                  )}

                  {activeQuote && !quoteCountdown.expired && (
                    <div className="space-y-0.5 rounded-lg bg-surface-low px-3 py-2 text-[11px] text-vpay-muted">
                      <p>Tỷ giá áp dụng: 1 USDC = {activeQuote.fxRateDisplay} ₫</p>
                      <p>
                        Hiệu lực khóa tỷ giá đến{" "}
                        {formatUnixTimestampVi(activeQuote.expiresAt)}
                      </p>
                      <TechDetails summary="Chi tiết báo giá tỷ giá" className="mt-1.5">
                        <p>
                          Chênh lệch đã tính vào số USDC:{" "}
                          {(activeQuote.spreadBps / 100).toLocaleString("vi-VN")}%
                        </p>
                        {activeQuote.sources?.length > 0 && (
                          <p>
                            Nguồn tham chiếu:{" "}
                            {activeQuote.sources.map((s) => s.name).join(", ")}
                          </p>
                        )}
                      </TechDetails>
                    </div>
                  )}

                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-vpay-muted">
                      Phí mạng Stellar ước tính
                    </span>
                    <span className="font-mono-tabular font-semibold text-vpay-ink">
                      ~
                      {formatAssetFromBaseUnits(estimatedFeeStroops, "XLM", {
                        showUnit: true,
                      })}{" "}
                      / lệnh
                    </span>
                  </div>

                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-vpay-muted">Phí nền tảng VPay</span>
                    <span className="font-mono-tabular font-semibold text-vpay-emerald">
                      0 {assetCode} (0%)
                    </span>
                  </div>
                </div>

                <Separator />

                <div className="space-y-1.5 rounded-xl bg-surface-low p-3 text-[11px] text-vpay-muted">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span>{TERMS.INSPECTION}</span>
                    <span className="font-semibold text-vpay-ink">
                      {formatDurationVi(deal.terms.inspection)}
                    </span>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2">
                    <span>Hạn gửi hàng</span>
                    <span className="font-semibold text-vpay-ink">
                      {formatDurationVi(deal.terms.ship_window)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 pt-1 font-semibold text-vpay-ink">
                    <ShieldCheck
                      className="h-3.5 w-3.5 text-vpay-emerald"
                      aria-hidden="true"
                    />
                    Cam kết điều khoản v{deal.version}
                  </div>
                  <p>{deal.terms.commitments}</p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      <ConfirmActionDialog
        open={leaveDialogOpen}
        onOpenChange={setLeaveDialogOpen}
        tone="destructive"
        title="Hủy giữ chỗ và rời giao dịch?"
        description="Nếu xác nhận, quyền giữ chỗ của bạn trên giao dịch này sẽ được giải phóng để người mua khác có thể tham gia. Bạn chưa chuyển tiền nên không phát sinh giao dịch tài chính."
        confirmLabel="Xác nhận hủy giữ chỗ"
        cancelLabel="Ở lại thanh toán"
        busy={leaving}
        onConfirm={handleLeave}
      />
    </div>
  );
}
