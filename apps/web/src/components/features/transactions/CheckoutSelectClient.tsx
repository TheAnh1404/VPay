"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { XlmAmount } from "@/components/shared/XlmAmount";
import { usePublicIdentity } from "@/components/live/session";
import {
  formatDurationVi,
  formatUnixTimestampVi,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { ApiFailure } from "@/services/stellar.service";
import type { LiveOrder } from "@/types/vpay";

interface CheckoutSelectClientProps {
  txId: string;
}

export function CheckoutSelectClient({ txId }: CheckoutSelectClientProps) {
  const router = useRouter();
  const session = usePublicIdentity();
  const [deal, setDeal] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusCode, setStatusCode] = useState<number | null>(null);

  const [signing, setSigning] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [submittedHash, setSubmittedHash] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(() => getUnixCountdownParts(0));

  const loadDeal = useCallback(async () => {
    if (!session.user) return;
    setLoading(true);
    setLoadError(null);
    setStatusCode(null);
    try {
      const data = await escrowService.getDeal(txId);
      setDeal(data);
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
  }, [session.user, txId]);

  useEffect(() => {
    if (session.user) {
      void loadDeal();
    } else if (session.user === null) {
      setLoading(false);
    }
  }, [session.user, loadDeal]);

  useEffect(() => {
    if (!deal?.reserved_until) return;
    setCountdown(getUnixCountdownParts(deal.reserved_until));
    const timer = window.setInterval(() => {
      setCountdown(getUnixCountdownParts(deal.reserved_until));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deal?.reserved_until]);

  const handleReconcile = async () => {
    if (!deal) return;
    setActionError(null);
    setReconciling(true);
    try {
      const updated = await escrowService.reconcileDeal(deal.id);
      setDeal(updated);
      if (updated.phase === "Funded" || updated.revision > 0) {
        router.push(VPAY_ROUTES.CHECKOUT_SUCCESS(updated.id));
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Chưa thể đối soát với Stellar."
      );
    } finally {
      setReconciling(false);
    }
  };

  const handleFund = async () => {
    if (!deal || !session.user) return;
    setActionError(null);
    setSigning(true);
    try {
      const res = await escrowService.invokeAction(deal.id, session.user.address, {
        action: "fund",
        version: deal.version,
        hash: deal.hash,
      });
      if ("hash" in res && res.hash) {
        setSubmittedHash(res.hash);
      }

      // Reconcile immediately and poll briefly until Soroban confirms Funded
      let current = await escrowService.reconcileDeal(deal.id);
      for (let i = 0; i < 4 && current.phase === "Processing"; i += 1) {
        await new Promise((r) => setTimeout(r, 1500));
        current = await escrowService.reconcileDeal(deal.id);
      }
      setDeal(current);

      if (current.phase === "Funded" || current.revision > 0) {
        router.push(VPAY_ROUTES.CHECKOUT_SUCCESS(current.id));
      }
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Không thể ký hoặc gửi giao dịch nạp ký quỹ XLM."
      );
    } finally {
      setSigning(false);
    }
  };

  const handleLeave = async () => {
    if (!deal) return;
    setActionError(null);
    setLeaving(true);
    try {
      await escrowService.leaveDeal(deal.id);
      router.push(VPAY_ROUTES.APP_TRANSACTIONS());
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Không thể rời giữ chỗ giao dịch."
      );
    } finally {
      setLeaving(false);
    }
  };

  if (loading || session.user === undefined) {
    return <StateDisplay variant="loading" />;
  }

  if (!session.user) {
    return null; // AppShell handles WalletGate
  }

  if (loadError || !deal) {
    return (
      <StateDisplay
        variant={statusCode === 403 ? "403" : statusCode === 404 ? "404" : "error"}
        title={`Không thể mở phiên thanh toán #${txId}`}
        description={loadError ?? undefined}
        onAction={() => void loadDeal()}
        secondaryActionLabel="Về danh sách giao dịch"
        secondaryActionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
      />
    );
  }

  const isBuyer = deal.buyer === session.user.address;
  const alreadyFunded =
    deal.phase !== "AwaitingBuyer" &&
    deal.phase !== "Reserved" &&
    deal.phase !== "Processing" &&
    deal.phase !== "Cancelled";
  const canFund =
    isBuyer &&
    (deal.phase === "Reserved" || deal.phase === "Processing") &&
    !countdown.expired;

  const latestFundReceipt = deal.receipts.find((r) => r.action === "fund");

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
          <Badge variant="accent">Ký nạp XLM (Soroban fund)</Badge>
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
            Giao dịch đã khóa XLM trên Soroban!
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

      {isBuyer && !alreadyFunded && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <Card className="rounded-xl">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <WalletCards className="h-4 w-4 text-vpay-emerald" />
                  Ký lệnh fund khóa XLM trên Stellar Testnet
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-low p-4">
                  <div>
                    <span className="text-xs font-medium text-vpay-muted">
                      Thời hạn giữ chỗ còn lại (reserved_until)
                    </span>
                    <div className="mt-1 font-mono-tabular text-2xl font-bold text-vpay-ink">
                      {deal.reserved_until ? countdown.label : "—"}
                    </div>
                    {deal.reserved_until > 0 && (
                      <span className="text-[11px] text-vpay-muted">
                        Hết hạn lúc: {formatUnixTimestampVi(deal.reserved_until)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-lowest px-3 py-2 text-xs">
                    <Clock className="h-4 w-4 text-vpay-emerald" />
                    <span>
                      {countdown.expired ? "Đã hết giữ chỗ" : "Đang giữ chỗ cho bạn"}
                    </span>
                  </div>
                </div>

                {countdown.expired && (
                  <Alert variant="warning">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Hết thời gian giữ chỗ</AlertTitle>
                    <AlertDescription className="text-xs">
                      Nếu bạn đã ký lệnh trước đó, hãy bấm Đối soát Stellar để
                      kiểm tra sổ cái. Nếu chưa ký, giữ chỗ sẽ được giải phóng.
                    </AlertDescription>
                  </Alert>
                )}

                <div className="space-y-2.5 rounded-xl border border-border bg-surface p-4 text-xs text-vpay-muted">
                  <p className="font-semibold text-vpay-ink">
                    Quy trình ký quỹ an toàn 2 chữ ký:
                  </p>
                  <p>
                    1. Máy chủ VPay chuẩn bị XDR lệnh <code>fund</code> trên hợp
                    đồng Soroban và đính kèm chữ ký điều phối viên.
                  </p>
                  <p>
                    2. Ví Varial mở cửa sổ xác nhận để bạn kiểm tra chính xác số
                    XLM và địa chỉ hợp đồng trước khi ký gửi lên Stellar Testnet.
                  </p>
                </div>

                {(submittedHash || latestFundReceipt?.hash) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/10 p-3.5 text-xs">
                    <span className="font-medium text-vpay-emerald-deep">
                      Đã ghi nhận Intent giao dịch Stellar:
                    </span>
                    <StellarTxBadge
                      hash={submittedHash || latestFundReceipt!.hash}
                      label="Intent"
                    />
                  </div>
                )}

                {actionError && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="text-xs">
                      {actionError}
                    </AlertDescription>
                  </Alert>
                )}

                <div className="flex flex-wrap gap-3 pt-1">
                  <Button
                    type="button"
                    variant="accent"
                    size="lg"
                    className="flex-1"
                    disabled={!canFund || signing || reconciling}
                    onClick={handleFund}
                  >
                    {signing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đang ký &amp; gửi lên Soroban...
                      </>
                    ) : (
                      <>
                        <Lock className="h-4 w-4" />
                        Ký nạp XLM bằng Varial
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

                {deal.phase === "Reserved" && (
                  <div className="border-t border-border pt-3 text-right">
                    <button
                      type="button"
                      disabled={leaving || signing}
                      onClick={handleLeave}
                      className="text-xs font-semibold text-vpay-muted hover:text-vpay-danger hover:underline"
                    >
                      {leaving ? "Đang hủy giữ chỗ..." : "Hủy giữ chỗ và rời giao dịch"}
                    </button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-5">
            <Card className="rounded-xl shadow-elevated">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="text-base">
                  Tóm tắt hợp đồng #{deal.id}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-4 text-xs">
                <div>
                  <p className="font-semibold text-sm text-vpay-ink">
                    {deal.terms.title}
                  </p>
                  <p className="mt-1 text-vpay-muted">
                    Người bán: <code className="font-mono-tabular">{truncateMiddle(deal.seller, 6, 4)}</code>
                  </p>
                  <p className="mt-0.5 text-vpay-muted">
                    Ví của bạn: <code className="font-mono-tabular">{truncateMiddle(session.user.address, 6, 4)}</code>
                  </p>
                </div>

                <Separator />

                <div className="space-y-2">
                  <div className="flex justify-between">
                    <span className="text-vpay-muted">Số lượng hàng hóa</span>
                    <span className="font-mono-tabular font-semibold">
                      {deal.terms.quantity}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-vpay-muted">Phí nền tảng VPay</span>
                    <span className="font-mono-tabular font-semibold text-vpay-emerald">
                      0 XLM (0%)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-vpay-muted">Hậu kiểm</span>
                    <span className="font-mono-tabular font-semibold">
                      {formatDurationVi(deal.terms.inspection)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-vpay-muted">Hạn gửi hàng</span>
                    <span className="font-mono-tabular font-semibold">
                      {formatDurationVi(deal.terms.ship_window)}
                    </span>
                  </div>
                </div>

                <Separator />

                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-bold text-vpay-ink">
                    Tổng XLM khóa ký quỹ
                  </span>
                  <XlmAmount
                    amount={deal.terms.amount}
                    showNetwork
                    size="lg"
                    className="items-end"
                  />
                </div>

                <div className="rounded-xl bg-surface-low p-3 text-[11px] text-vpay-muted">
                  <div className="flex items-center gap-1.5 font-semibold text-vpay-ink">
                    <ShieldCheck className="h-3.5 w-3.5 text-vpay-emerald" />
                    Cam kết điều khoản v{deal.version}
                  </div>
                  <p className="mt-1">{deal.terms.commitments}</p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
