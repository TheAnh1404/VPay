"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  Gavel,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Truck,
  WalletCards,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { TechDetails } from "@/components/shared/TechDetails";
import { useSession } from "@/components/live/session";
import { InviteSignInButton } from "@/components/features/auth/InviteSignInButton";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import {
  formatAssetFromBaseUnits,
  formatDurationVi,
  formatVndInteger,
  truncateMiddle,
} from "@/lib/formatters";
import { errorMessage } from "@/lib/errors";
import { inspectionWindowLabel, TERMS } from "@/lib/terminology";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { ApiFailure } from "@/services/stellar.service";
import type { LiveInviteTerms } from "@/types/vpay";
import {
  ESTIMATED_NETWORK_FEE_STROOPS,
  readInviteConsent,
  writeInviteConsent,
} from "./checkout-helpers";
import { BuyerProgressStepper } from "./BuyerProgressStepper";
import { WalletSelectorCard } from "./WalletSelectorCard";

interface BuyerJoinClientProps {
  token: string;
}

export function BuyerJoinClient({ token }: BuyerJoinClientProps) {
  const router = useRouter();
  const session = useSession();
  const signedIn = Boolean(session.user);
  const sessionKnown = session.user !== undefined;

  const [invite, setInvite] = useState<LiveInviteTerms | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadStatus, setLoadStatus] = useState<number | null>(null);

  const [agreed, setAgreed] = useState(false);
  const [selectedWallet, setSelectedWallet] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const errorAlertRef = useRef<HTMLDivElement | null>(null);

  const loadInvite = useCallback(async () => {
    if (!sessionKnown) return;
    setLoading(true);
    setLoadError(null);
    setLoadStatus(null);
    try {
      const data = signedIn
        ? await escrowService.getInviteTerms(token)
        : await escrowService.getInvitePreview(token);
      setInvite(data);
      setAgreed(readInviteConsent(token, data.version, data.hash));
      void escrowService.recordInviteOpen(token).catch(() => {});
    } catch (err) {
      setInvite(null);
      if (err instanceof ApiFailure) {
        setLoadStatus(err.status);
      }
      setLoadError(
        errorMessage(err, "Không tải được thông tin lời mời giao dịch.")
      );
    } finally {
      setLoading(false);
    }
  }, [sessionKnown, signedIn, token]);

  useEffect(() => {
    void loadInvite();
  }, [loadInvite]);

  useEffect(() => {
    if (actionError) {
      errorAlertRef.current?.focus();
    }
  }, [actionError]);

  const handleToggleConsent = (checked: boolean) => {
    if (!invite) return;
    setAgreed(checked);
    writeInviteConsent(token, invite.version, invite.hash, checked);
    if (checked) setActionError(null);
  };

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invite || !session.user) return;
    if (!agreed) {
      setActionError(
        "Vui lòng đánh dấu đồng ý điều khoản trước khi giữ chỗ giao dịch."
      );
      return;
    }
    const walletToUse = session.user.email
      ? selectedWallet ?? undefined
      : session.user.address ?? undefined;
    if (!walletToUse) {
      setActionError(
        `Vui lòng chọn hoặc liên kết một ${TERMS.VARIAL_WALLET} trước khi giữ chỗ.`
      );
      return;
    }

    setActionError(null);
    setSubmitting(true);
    try {
      const deal = await escrowService.acceptInvite(token, {
        version: invite.version,
        hash: invite.hash,
        walletAddress: walletToUse,
      });
      router.push(VPAY_ROUTES.CHECKOUT(deal.id));
    } catch (err) {
      setActionError(
        errorMessage(
          err,
          "Không thể giữ chỗ giao dịch. Có thể điều khoản vừa được cập nhật."
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!session.error && (session.user === undefined || loading)) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <StateDisplay
          variant="loading"
          title="Đang tải thông tin lời mời..."
          description="Hệ thống đang kiểm tra điều khoản giao dịch mới nhất."
        />
      </div>
    );
  }

  if (session.error || loadError || !invite) {
    const variant =
      loadStatus === 404
        ? "404"
        : loadStatus === 410 || loadStatus === 409
          ? "expired"
          : "error";
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
        <StateDisplay
          variant={variant}
          headingAs="h1"
          title={
            variant === "expired"
              ? "Liên kết mời không còn hiệu lực"
              : "Không thể mở lời mời giao dịch"
          }
          description={
            loadError ||
            session.error ||
            "Liên kết mời có thể đã hết hạn, bị thu hồi hoặc giao dịch đã có người mua khác giữ chỗ."
          }
          actionLabel="Thử tải lại"
          onAction={() => void (session.error ? session.load() : loadInvite())}
          secondaryActionLabel="Nhập mã mời khác"
          secondaryActionHref={VPAY_ROUTES.JOIN_ROOT}
        />
      </div>
    );
  }

  const assetCode = getDealAsset(invite);
  const principalMinor = getDealPrincipalMinor(invite);
  const vndInfo = getDealVndInfo(invite);
  const isVndQuoted = invite.pricingMode === "VND_QUOTED";
  const showWalletSelection = Boolean(
    session.user && !invite.ownOffer && !invite.buyerWallet
  );
  const currentStepIndex: 0 | 1 = showWalletSelection && agreed ? 1 : 0;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <BuyerProgressStepper currentStepIndex={currentStepIndex} />

      {/* Top Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-low p-4 shadow-card">
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge variant="emerald">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Ký quỹ {assetCode} •{" "}
            {invite.network === "PUBLIC" ? "Stellar Mainnet" : "Stellar Testnet"}
          </Badge>
          <span
            title={`#${invite.id}`}
            className="font-mono-tabular text-sm font-semibold text-vpay-ink"
          >
            {TERMS.DEAL} #{truncateMiddle(invite.id, 8, 6)}
          </span>
          <Badge variant="secondary" className="font-mono-tabular">
            Phiên bản {invite.version}
          </Badge>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void loadInvite()}
          className="min-h-9"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Làm mới điều khoản
        </Button>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* Left Column: Terms & Seller Commitments */}
        <div className="min-w-0 space-y-6 lg:col-span-7">
          <Card className="rounded-xl">
            <CardContent className="space-y-3 p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="accent">
                  Lời mời tham gia {TERMS.DEAL.toLowerCase()} {assetCode}
                </Badge>
                <span className="text-xs text-vpay-muted">
                  Người bán:{" "}
                  <strong className="text-vpay-ink">{invite.sellerName}</strong>
                </span>
              </div>
              <h1 className="text-xl font-bold tracking-tight text-vpay-ink sm:text-2xl">
                {invite.title}
              </h1>
              <p className="text-sm leading-relaxed text-vpay-muted">
                Khoản {assetCode} của bạn sẽ được khóa an toàn trong tài khoản ký
                quỹ độc lập và chỉ {TERMS.RELEASE.toLowerCase()} cho người bán
                sau khi giao hàng thành công và hoàn tất{" "}
                <strong className="text-vpay-ink">
                  {inspectionWindowLabel(invite.inspection)}
                </strong>
                .
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-xl">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <FileText
                  className="h-4 w-4 text-vpay-emerald"
                  aria-hidden="true"
                />
                Thông tin hàng hóa &amp; Cam kết của Người bán
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-5 text-sm">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-surface-low p-3.5">
                  <span className="text-xs font-medium text-vpay-muted">
                    Số lượng
                  </span>
                  <p className="mt-1 font-mono-tabular text-base font-bold text-vpay-ink">
                    {invite.quantity}
                  </p>
                </div>
                <div className="rounded-xl bg-surface-low p-3.5">
                  <span className="text-xs font-medium text-vpay-muted">
                    Hạn gửi hàng
                  </span>
                  <p className="mt-1 font-mono-tabular text-base font-bold text-vpay-ink">
                    {formatDurationVi(invite.ship_window)}
                  </p>
                </div>
                <div className="rounded-xl bg-surface-low p-3.5">
                  <span className="text-xs font-medium text-vpay-muted">
                    Hạn trả hàng
                  </span>
                  <p className="mt-1 font-mono-tabular text-base font-bold text-vpay-ink">
                    {formatDurationVi(invite.return_window)}
                  </p>
                </div>
              </div>

              {invite.description && (
                <div className="rounded-xl border border-border bg-surface p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                    Mô tả chi tiết
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-vpay-ink">
                    {invite.description}
                  </p>
                </div>
              )}

              {invite.condition && (
                <div className="rounded-xl border border-border bg-surface p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                    Tình trạng hàng hóa
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-vpay-ink">
                    {invite.condition}
                  </p>
                </div>
              )}

              <div className="rounded-xl border border-vpay-emerald/25 bg-vpay-emerald/5 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald-deep">
                  Cam kết nghiệm thu
                </p>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-vpay-ink">
                  {invite.commitments}
                </p>
              </div>

              <div className="rounded-xl border border-border bg-surface p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Điều kiện trả hàng &amp; {TERMS.REFUND.toLowerCase()}
                </p>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-vpay-ink">
                  {invite.returnTerms}
                </p>
              </div>

              {!session.user && (
                <Alert variant="info">
                  <WalletCards className="h-4 w-4" />
                  <AlertTitle>Đang xem bản tóm tắt công khai</AlertTitle>
                  <AlertDescription className="text-xs">
                    Đăng nhập để xem đầy đủ tệp đính kèm, chọn ví và giữ chỗ
                    giao dịch.
                  </AlertDescription>
                </Alert>
              )}

              <TechDetails summary="Chi tiết kỹ thuật">
                <div className="flex flex-wrap justify-between gap-2">
                  <span>Mạng lưới:</span>
                  <code className="font-mono-tabular text-vpay-ink">
                    {invite.network}
                  </code>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <span>Phiên bản điều khoản:</span>
                  <code className="font-mono-tabular text-vpay-ink">
                    v{invite.version}
                  </code>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <span>Mã băm kiểm chứng (Hash):</span>
                  <code className="font-mono-tabular break-all text-vpay-ink">
                    {invite.hash}
                  </code>
                </div>
              </TechDetails>
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Sticky Summary, Wallet Choice & Accept */}
        <div className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:col-span-5">
          <Card className="rounded-xl shadow-elevated">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">
                Tổng quan thanh toán &amp; Giữ chỗ
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <div className="space-y-2.5 text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-vpay-muted">
                    Số tiền ký quỹ ({assetCode})
                  </span>
                  <span className="font-mono-tabular font-semibold text-vpay-ink">
                    {isVndQuoted && principalMinor === "0"
                      ? invite.indicativeFx?.indicativeUsdcMinor
                        ? `~${formatAssetFromBaseUnits(invite.indicativeFx.indicativeUsdcMinor, assetCode, { showUnit: true })} (khóa ở bước thanh toán)`
                        : "Khóa theo tỷ giá ở bước thanh toán"
                      : formatAssetFromBaseUnits(principalMinor, assetCode, {
                          showUnit: true,
                        })}
                  </span>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="flex items-center gap-1.5 text-vpay-muted">
                    <span>Giá trị quy đổi VND</span>
                    <Badge
                      variant={vndInfo.mode === "locked" ? "emerald" : "secondary"}
                      className="px-1.5 py-0 text-[10px]"
                    >
                      {vndInfo.mode === "locked" ? "Giá niêm yết" : "Tham khảo"}
                    </Badge>
                  </span>
                  <span className="font-mono-tabular font-semibold text-vpay-ink">
                    {vndInfo.vndAmount ? formatVndInteger(vndInfo.vndAmount) : "—"}
                  </span>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-vpay-muted">Phí nền tảng VPay</span>
                  <span className="font-mono-tabular font-semibold text-vpay-emerald">
                    {invite.fee} {assetCode} (0%)
                  </span>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-vpay-muted">Phí mạng Stellar ước tính</span>
                  <span className="font-mono-tabular font-semibold text-vpay-ink">
                    ~
                    {formatAssetFromBaseUnits(
                      ESTIMATED_NETWORK_FEE_STROOPS,
                      "XLM",
                      { showUnit: true }
                    )}{" "}
                    / lệnh
                  </span>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-vpay-muted">Thời hạn {TERMS.INSPECTION.toLowerCase()}</span>
                  <span className="font-mono-tabular font-semibold text-vpay-ink">
                    {formatDurationVi(invite.inspection)}
                  </span>
                </div>
              </div>

              <Separator />

              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-bold text-vpay-ink">
                  Tổng giá trị được bảo vệ
                </span>
                {isVndQuoted && principalMinor === "0" && vndInfo.vndAmount ? (
                  <div className="text-right">
                    <div className="font-mono-tabular text-lg font-bold text-vpay-ink">
                      {formatVndInteger(vndInfo.vndAmount)}
                    </div>
                    <div className="text-[11px] text-vpay-muted">
                      {invite.indicativeFx?.indicativeUsdcMinor
                        ? `≈ ${formatAssetFromBaseUnits(invite.indicativeFx.indicativeUsdcMinor, assetCode, { showUnit: true })} • Khóa khi thanh toán`
                        : `Khóa số ${assetCode} ở bước thanh toán`}
                    </div>
                  </div>
                ) : (
                  <EscrowAmount
                    amount={principalMinor}
                    asset={assetCode}
                    vndAmount={vndInfo.vndAmount}
                    vndLabelMode={vndInfo.mode}
                    showNetwork
                    size="lg"
                    className="items-end"
                  />
                )}
              </div>

              <div className="space-y-2 rounded-xl bg-surface-low p-3.5 text-xs text-vpay-muted">
                <div className="flex items-center gap-2 text-vpay-ink">
                  <Lock
                    className="h-3.5 w-3.5 shrink-0 text-vpay-emerald"
                    aria-hidden="true"
                  />
                  <span>Khóa {assetCode} an toàn cho đến khi bạn xác nhận nhận hàng</span>
                </div>
                <div className="flex items-center gap-2">
                  <Truck
                    className="h-3.5 w-3.5 shrink-0 text-vpay-emerald"
                    aria-hidden="true"
                  />
                  <span>
                    Người bán gửi hàng trong {formatDurationVi(invite.ship_window)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock
                    className="h-3.5 w-3.5 shrink-0 text-vpay-emerald"
                    aria-hidden="true"
                  />
                  <span>
                    {inspectionWindowLabel(invite.inspection)} sau khi nhận hàng
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Gavel
                    className="h-3.5 w-3.5 shrink-0 text-vpay-emerald"
                    aria-hidden="true"
                  />
                  <span>Hỗ trợ {TERMS.DISPUTE.toLowerCase()} &amp; phân xử minh bạch</span>
                </div>
              </div>

              {actionError && (
                <div
                  ref={errorAlertRef}
                  tabIndex={-1}
                  className="focus:outline-none"
                >
                  <Alert variant="destructive" role="alert">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="space-y-2 text-xs">
                      <p>{actionError}</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-9"
                        onClick={() => {
                          writeInviteConsent(
                            token,
                            invite.version,
                            invite.hash,
                            false
                          );
                          setAgreed(false);
                          void loadInvite();
                        }}
                      >
                        Tải lại điều khoản hiện tại
                      </Button>
                    </AlertDescription>
                  </Alert>
                </div>
              )}

              {!session.user ? (
                <div className="space-y-3 pt-1">
                  <InviteSignInButton next={VPAY_ROUTES.JOIN_INVITE(token)} />
                  <Button variant="outline" size="default" className="w-full" asChild>
                    <Link href={VPAY_ROUTES.JOIN_AGREEMENT(token)}>
                      Xem toàn văn thỏa thuận 4 điều khoản
                    </Link>
                  </Button>
                </div>
              ) : invite.ownOffer ? (
                <div className="space-y-3 pt-1">
                  <Alert variant="info">
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertDescription className="text-xs">
                      Bạn là người bán của giao dịch này.
                    </AlertDescription>
                  </Alert>
                  <Button variant="default" className="w-full" asChild>
                    <Link href={VPAY_ROUTES.APP_TX_DETAIL(invite.id)}>
                      Quản lý giao dịch của bạn
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                </div>
              ) : invite.buyerWallet ? (
                <div className="space-y-3 pt-1">
                  <Alert variant="info">
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertDescription className="text-xs">
                      Giao dịch đã giữ chỗ với ví{" "}
                      <code className="font-mono-tabular font-semibold">
                        {truncateMiddle(invite.buyerWallet, 6, 4)}
                      </code>
                      .
                    </AlertDescription>
                  </Alert>
                  <Button variant="accent" size="lg" className="w-full" asChild>
                    <Link href={VPAY_ROUTES.CHECKOUT(invite.id)}>
                      Tiếp tục kiểm tra ví &amp; ký quỹ
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleAccept} className="space-y-4 pt-1">
                  <div className="flex items-start gap-2.5 rounded-xl border border-border bg-surface p-3.5">
                    <Checkbox
                      id="join-accept-terms"
                      checked={agreed}
                      onCheckedChange={(checked) =>
                        handleToggleConsent(checked === true)
                      }
                      className="mt-0.5"
                    />
                    <Label
                      htmlFor="join-accept-terms"
                      className="cursor-pointer text-xs leading-relaxed text-vpay-ink"
                    >
                      Tôi đã kiểm tra thông tin sản phẩm, thời hạn{" "}
                      <strong>{inspectionWindowLabel(invite.inspection)}</strong>{" "}
                      và đồng ý với toàn bộ điều khoản giao dịch (phiên bản{" "}
                      <strong>v{invite.version}</strong>).
                    </Label>
                  </div>

                  <WalletSelectorCard
                    user={session.user}
                    selectedWallet={selectedWallet}
                    onSelectWallet={(addr) => {
                      setSelectedWallet(addr);
                      setActionError(null);
                    }}
                    onConnectWallet={(expected) =>
                      session.connect(expected, { forcePrompt: true })
                    }
                    expectedWallet={invite.buyerWallet}
                    disabled={submitting}
                    assetCode={assetCode}
                    context="join"
                  />

                  {session.user.tradingRestricted && (
                    <Alert variant="warning">
                      <AlertDescription className="text-xs">
                        Tài khoản hiện đang bị hạn chế tham gia giao dịch mới.
                      </AlertDescription>
                    </Alert>
                  )}

                  <Button
                    type="submit"
                    variant="accent"
                    size="lg"
                    className="w-full"
                    disabled={
                      submitting ||
                      !agreed ||
                      !selectedWallet ||
                      Boolean(session.user.tradingRestricted)
                    }
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đang giữ chỗ giao dịch...
                      </>
                    ) : (
                      <>
                        Giữ chỗ &amp; kiểm tra ví
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </Button>

                  <Button variant="outline" size="default" className="w-full" asChild>
                    <Link href={VPAY_ROUTES.JOIN_AGREEMENT(token)}>
                      Xem toàn văn thỏa thuận 4 điều khoản
                    </Link>
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
