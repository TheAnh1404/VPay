"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileCheck2,
  Gavel,
  Loader2,
  Lock,
  Truck,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/components/ui/toast";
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
} from "@/components/features/checkout/checkout-helpers";
import { BuyerProgressStepper } from "@/components/features/checkout/BuyerProgressStepper";
import { WalletSelectorCard } from "@/components/features/checkout/WalletSelectorCard";

interface BuyerAgreementClientProps {
  token: string;
}

export function BuyerAgreementClient({ token }: BuyerAgreementClientProps) {
  const router = useRouter();
  const session = useSession();
  const { pushToast } = useToast();
  const signedIn = Boolean(session.user);
  const sessionKnown = session.user !== undefined;

  const [invite, setInvite] = useState<LiveInviteTerms | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadStatus, setLoadStatus] = useState<number | null>(null);

  const [agreed, setAgreed] = useState(false);
  const [carriedFromJoin, setCarriedFromJoin] = useState(false);
  const [selectedWallet, setSelectedWallet] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [requestMessage, setRequestMessage] = useState("");

  const errorAlertRef = useRef<HTMLDivElement | null>(null);

  async function handleTermsRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invite) return;
    const form = event.currentTarget;
    setRequesting(true);
    setRequestMessage("");
    setErrorMsg(null);
    try {
      await escrowService.requestTermsChange(token, {
        content: String(new FormData(form).get("content") ?? ""),
        version: invite.version,
      });
      form.reset();
      const msg =
        "Đã gửi yêu cầu chỉnh điều khoản tới người bán. Bạn có thể quay lại lời mời sau khi người bán cập nhật.";
      setRequestMessage(msg);
      pushToast({ tone: "emerald", title: "Đã gửi yêu cầu chỉnh điều khoản" });
    } catch (cause) {
      setErrorMsg(
        errorMessage(cause, "Chưa gửi được yêu cầu chỉnh điều khoản.")
      );
    } finally {
      setRequesting(false);
    }
  }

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
      const storedConsent = readInviteConsent(token, data.version, data.hash);
      setAgreed(storedConsent);
      setCarriedFromJoin(storedConsent);
      void escrowService.recordInviteOpen(token).catch(() => {});
    } catch (err) {
      setInvite(null);
      if (err instanceof ApiFailure) {
        setLoadStatus(err.status);
      }
      setLoadError(
        errorMessage(err, "Không tải được văn bản thỏa thuận cho lời mời này.")
      );
    } finally {
      setLoading(false);
    }
  }, [sessionKnown, signedIn, token]);

  useEffect(() => {
    void loadInvite();
  }, [loadInvite]);

  useEffect(() => {
    if (errorMsg) {
      errorAlertRef.current?.focus();
    }
  }, [errorMsg]);

  const handleToggleConsent = (checked: boolean) => {
    if (!invite) return;
    setAgreed(checked);
    setCarriedFromJoin(false);
    writeInviteConsent(token, invite.version, invite.hash, checked);
    if (checked) setErrorMsg(null);
  };

  const handleAcceptAndContinue = async () => {
    if (!invite || !session.user) return;
    if (!agreed) {
      setErrorMsg(
        `Vui lòng đánh dấu đồng ý thỏa thuận trước khi chuyển sang bước kiểm tra ví và ký quỹ ${getDealAsset(invite)}.`
      );
      return;
    }
    const walletToUse = session.user.email
      ? selectedWallet ?? undefined
      : session.user.address ?? undefined;
    if (!walletToUse) {
      setErrorMsg(
        `Vui lòng chọn hoặc liên kết một ${TERMS.VARIAL_WALLET} trước khi giữ chỗ.`
      );
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      const deal = await escrowService.acceptInvite(token, {
        version: invite.version,
        hash: invite.hash,
        walletAddress: walletToUse,
      });
      router.push(VPAY_ROUTES.CHECKOUT(deal.id));
    } catch (err) {
      setErrorMsg(
        errorMessage(
          err,
          "Không thể chấp nhận thỏa thuận. Vui lòng tải lại phiên bản mới nhất."
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!session.error && (session.user === undefined || loading)) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <StateDisplay variant="loading" />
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
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <StateDisplay
          variant={variant}
          headingAs="h1"
          title={
            variant === "expired"
              ? "Thỏa thuận lời mời không còn hiệu lực"
              : "Không thể tải văn bản thỏa thuận"
          }
          description={
            loadError ||
            session.error ||
            "Liên kết mời có thể đã hết hạn hoặc bị người tạo thu hồi."
          }
          actionLabel="Thử lại"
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
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <BuyerProgressStepper currentStepIndex={currentStepIndex} />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-lowest p-4 shadow-card">
        <Button variant="ghost" size="sm" asChild className="min-h-9 px-2">
          <Link href={VPAY_ROUTES.JOIN_INVITE(token)}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Quay lại tóm tắt lời mời
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <span
            title={`#${invite.id}`}
            className="font-mono-tabular text-xs font-bold text-vpay-ink"
          >
            {TERMS.DEAL} #{truncateMiddle(invite.id, 8, 6)}
          </span>
          <Badge variant="emerald">
            Ký quỹ {assetCode} •{" "}
            {invite.network === "PUBLIC" ? "Stellar Mainnet" : "Stellar Testnet"}
          </Badge>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-5 lg:col-span-8">
          <Card className="rounded-xl">
            <CardHeader className="border-b border-border pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="emerald" className="gap-1">
                  <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Thỏa thuận ký quỹ điện tử
                </Badge>
                <span className="font-mono-tabular text-xs text-vpay-muted">
                  Phiên bản v{invite.version}
                </span>
              </div>
              <h1
                title={`#${invite.id}`}
                className="mt-2 break-words text-xl font-bold tracking-tight text-vpay-ink sm:text-2xl"
              >
                Toàn văn thỏa thuận {TERMS.DEAL.toLowerCase()} #{truncateMiddle(invite.id, 8, 6)}
              </h1>
              <p className="text-sm text-vpay-muted">
                Kiểm tra đầy đủ 4 điều khoản về hàng hóa, số tiền quy đổi, thời
                hạn giao nhận và {TERMS.INSPECTION.toLowerCase()} trước khi giữ
                chỗ.
              </p>
            </CardHeader>

            <CardContent className="space-y-5 pt-5">
              {/* Clause 1 */}
              <div className="space-y-2 rounded-xl border border-border bg-surface-low/60 p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-vpay-ink">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">
                    1
                  </span>
                  Hàng hóa &amp; Cam kết của Người bán ({invite.sellerName})
                </h2>
                {invite.sellerCompletedDeals != null && (
                  <p className="pl-7 text-xs text-vpay-muted">
                    Người bán đã hoàn tất{" "}
                    <strong className="text-vpay-ink">
                      {invite.sellerCompletedDeals}
                    </strong>{" "}
                    giao dịch thành công trên VPay.
                  </p>
                )}
                <div className="space-y-2 pl-7 text-sm text-vpay-ink">
                  <p className="font-semibold">
                    {invite.title} (Số lượng: {invite.quantity})
                  </p>
                  {invite.description && (
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-vpay-muted">
                      {invite.description}
                    </p>
                  )}
                  {invite.condition && (
                    <p className="text-xs text-vpay-muted">
                      <strong>Tình trạng:</strong> {invite.condition}
                    </p>
                  )}
                  {Boolean(invite.productFiles?.length) && (
                    <ul className="space-y-1 text-sm">
                      {invite.productFiles?.map((file) => (
                        <li key={file.id}>
                          <a
                            href={escrowService.getInviteProductUrl(
                              token,
                              file.id
                            )}
                            className="inline-flex min-h-9 items-center break-words font-medium text-vpay-emerald underline"
                          >
                            {file.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="rounded-lg border border-vpay-emerald/25 bg-surface-lowest p-3 text-xs">
                    <span className="font-semibold text-vpay-emerald-deep">
                      Cam kết nghiệm thu:{" "}
                    </span>
                    <span className="text-vpay-ink">{invite.commitments}</span>
                  </div>
                </div>
              </div>

              {/* Clause 2 */}
              <div className="space-y-2 rounded-xl border border-border bg-surface-low/60 p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-vpay-ink">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">
                    2
                  </span>
                  Giá trị {assetCode} ký quỹ, Quy đổi VND &amp; Phí
                </h2>
                <div className="grid gap-2 pl-7 text-xs sm:grid-cols-3">
                  <div className="rounded-lg bg-surface-lowest p-3">
                    <span className="text-vpay-muted">
                      Số tiền ký quỹ ({assetCode}):
                    </span>
                    <div className="mt-1 font-mono-tabular text-sm font-bold text-vpay-ink">
                      {isVndQuoted && principalMinor === "0"
                        ? invite.indicativeFx?.indicativeUsdcMinor
                          ? `~${formatAssetFromBaseUnits(invite.indicativeFx.indicativeUsdcMinor, assetCode, { showUnit: true })}`
                          : "Khóa khi thanh toán"
                        : formatAssetFromBaseUnits(principalMinor, assetCode, {
                            showUnit: true,
                          })}
                    </div>
                  </div>
                  <div className="rounded-lg bg-surface-lowest p-3">
                    <span className="text-vpay-muted">
                      Giá trị VND{" "}
                      {vndInfo.mode === "locked"
                        ? "(đã khóa niêm yết)"
                        : "(tham khảo)"}
                      :
                    </span>
                    <div className="mt-1 font-mono-tabular text-sm font-bold text-vpay-ink">
                      {vndInfo.vndAmount
                        ? formatVndInteger(vndInfo.vndAmount)
                        : "—"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-surface-lowest p-3">
                    <span className="text-vpay-muted">
                      Phí nền tảng &amp; Phí mạng:
                    </span>
                    <div className="mt-1 font-mono-tabular text-xs font-bold text-vpay-emerald">
                      {invite.fee} {assetCode} (0%) • Phí mạng ~
                      {formatAssetFromBaseUnits(
                        ESTIMATED_NETWORK_FEE_STROOPS,
                        "XLM",
                        { showUnit: true }
                      )}{" "}
                      / lệnh
                    </div>
                  </div>
                </div>
              </div>

              {/* Clause 3 */}
              <div className="space-y-2 rounded-xl border border-border bg-surface-low/60 p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-vpay-ink">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">
                    3
                  </span>
                  Khóa tiền an toàn &amp; Thời hạn gửi hàng
                </h2>
                <ul className="space-y-2 pl-7 text-xs leading-relaxed text-vpay-muted">
                  <li className="flex items-start gap-2">
                    <Lock
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald"
                      aria-hidden="true"
                    />
                    <span>
                      {assetCode} được giữ độc lập trong tài khoản ký quỹ an toàn
                      và chỉ {TERMS.RELEASE.toLowerCase()} khi bạn xác nhận hài
                      lòng hoặc theo kết luận phân xử.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Truck
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald"
                      aria-hidden="true"
                    />
                    <span>
                      Người bán có{" "}
                      <strong className="text-vpay-ink">
                        {formatDurationVi(invite.ship_window)}
                      </strong>{" "}
                      sau khi giao dịch đã ký quỹ để bàn giao hàng. Trước khi
                      người bán bàn giao hàng, bạn có quyền gửi yêu cầu hủy đơn.
                    </span>
                  </li>
                </ul>
              </div>

              {/* Clause 4 */}
              <div className="space-y-2 rounded-xl border border-border bg-surface-low/60 p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-vpay-ink">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">
                    4
                  </span>
                  {inspectionWindowLabel(invite.inspection)} &amp; Điều kiện trả
                  hàng
                </h2>
                <ul className="space-y-2 pl-7 text-xs leading-relaxed text-vpay-muted">
                  <li className="flex items-start gap-2">
                    <Clock
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald"
                      aria-hidden="true"
                    />
                    <span>
                      Sau khi đơn vị vận chuyển xác nhận đã giao hàng, bạn có{" "}
                      <strong className="text-vpay-ink">
                        {formatDurationVi(invite.inspection)}
                      </strong>{" "}
                      để kiểm tra hàng và bấm{" "}
                      <strong className="text-vpay-ink">
                        xác nhận {TERMS.RELEASE.toLowerCase()}
                      </strong>{" "}
                      hoặc{" "}
                      <strong className="text-vpay-ink">
                        mở {TERMS.DISPUTE.toLowerCase()}
                      </strong>
                      .
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Gavel
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald"
                      aria-hidden="true"
                    />
                    <span>
                      Chính sách trả hàng (
                      {formatDurationVi(invite.return_window)}):{" "}
                      {invite.returnTerms}
                    </span>
                  </li>
                </ul>
              </div>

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

        <div className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:col-span-4">
          <Card className="rounded-xl shadow-elevated">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">
                Xác nhận thỏa thuận &amp; Giữ chỗ
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-vpay-muted">Người bán</span>
                  <span className="font-semibold text-vpay-ink">
                    {invite.sellerName}
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-vpay-muted">Phiên bản điều khoản</span>
                  <span className="font-mono-tabular font-semibold text-vpay-ink">
                    v{invite.version}
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-vpay-muted">Phí mạng ước tính</span>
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
                <Separator />
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-bold text-vpay-ink">
                    Tổng cần ký quỹ
                  </span>
                  {isVndQuoted && principalMinor === "0" && vndInfo.vndAmount ? (
                    <div className="text-right">
                      <div className="font-mono-tabular text-base font-bold text-vpay-ink">
                        {formatVndInteger(vndInfo.vndAmount)}
                      </div>
                      <div className="text-[11px] text-vpay-muted">
                        {invite.indicativeFx?.indicativeUsdcMinor
                          ? `≈ ${formatAssetFromBaseUnits(invite.indicativeFx.indicativeUsdcMinor, assetCode, { showUnit: true })} • Khóa khi thanh toán`
                          : `Khóa ${assetCode} ở bước tiếp theo`}
                      </div>
                    </div>
                  ) : (
                    <EscrowAmount
                      amount={principalMinor}
                      asset={assetCode}
                      vndAmount={vndInfo.vndAmount}
                      vndLabelMode={vndInfo.mode}
                      showNetwork
                      size="md"
                      className="items-end"
                    />
                  )}
                </div>
              </div>

              {errorMsg && (
                <div
                  ref={errorAlertRef}
                  tabIndex={-1}
                  className="focus:outline-none"
                >
                  <Alert variant="destructive" role="alert">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="text-xs">
                      {errorMsg}
                    </AlertDescription>
                  </Alert>
                </div>
              )}

              {signedIn && !invite.ownOffer && !invite.buyerWallet && (
                <details className="space-y-3 rounded-lg border border-border p-3 text-sm">
                  <summary className="flex min-h-9 cursor-pointer items-center font-medium text-vpay-ink">
                    Đề nghị người bán chỉnh điều khoản
                  </summary>
                  <form
                    className="space-y-2.5 pt-2"
                    onSubmit={(event) => void handleTermsRequest(event)}
                  >
                    <Label htmlFor="terms-request" className="text-xs">
                      Nội dung cần chỉnh
                    </Label>
                    <Textarea
                      id="terms-request"
                      name="content"
                      maxLength={1500}
                      placeholder="Nhập điểm bạn muốn người bán điều chỉnh (ví dụ: thời hạn hậu kiểm, mô tả sản phẩm)..."
                      required
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="outline"
                      disabled={requesting}
                      className="min-h-9"
                    >
                      {requesting ? "Đang gửi..." : "Gửi yêu cầu"}
                    </Button>
                  </form>
                  {requestMessage && (
                    <p
                      role="status"
                      className="text-xs font-medium text-vpay-emerald"
                    >
                      {requestMessage}
                    </p>
                  )}
                </details>
              )}

              {!session.user ? (
                <InviteSignInButton next={VPAY_ROUTES.JOIN_AGREEMENT(token)} />
              ) : invite.ownOffer ? (
                <Button variant="default" className="w-full" asChild>
                  <Link href={VPAY_ROUTES.APP_TX_DETAIL(invite.id)}>
                    Quản lý giao dịch của bạn
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              ) : invite.buyerWallet ? (
                <Button variant="accent" size="lg" className="w-full" asChild>
                  <Link href={VPAY_ROUTES.CHECKOUT(invite.id)}>
                    Tiếp tục kiểm tra ví &amp; ký quỹ
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              ) : (
                <>
                  <div className="space-y-2 rounded-xl border border-border bg-surface-low p-3.5">
                    <div className="flex items-start gap-2.5">
                      <Checkbox
                        id="agree-terms-unified"
                        checked={agreed}
                        onCheckedChange={(v) =>
                          handleToggleConsent(v === true)
                        }
                        className="mt-0.5"
                      />
                      <Label
                        htmlFor="agree-terms-unified"
                        className="cursor-pointer text-xs leading-relaxed text-vpay-ink"
                      >
                        Tôi đã xem kỹ 4 điều khoản, thời hạn{" "}
                        <strong>
                          {inspectionWindowLabel(invite.inspection)}
                        </strong>{" "}
                        và đồng ý tham gia giao dịch (phiên bản{" "}
                        <strong>v{invite.version}</strong>).
                      </Label>
                    </div>
                    {carriedFromJoin && agreed && (
                      <p className="flex items-center gap-1.5 pl-6 text-[11px] font-medium text-vpay-emerald">
                        <CheckCircle2
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        Đã giữ nguyên xác nhận từ màn hình tóm tắt lời mời.
                      </p>
                    )}
                  </div>

                  <WalletSelectorCard
                    user={session.user}
                    selectedWallet={selectedWallet}
                    onSelectWallet={(addr) => {
                      setSelectedWallet(addr);
                      setErrorMsg(null);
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
                        Tài khoản đang bị hạn chế tham gia giao dịch mới.
                      </AlertDescription>
                    </Alert>
                  )}

                  <Button
                    type="button"
                    variant="accent"
                    size="lg"
                    className="w-full"
                    disabled={
                      submitting ||
                      !agreed ||
                      !selectedWallet ||
                      Boolean(session.user.tradingRestricted)
                    }
                    onClick={handleAcceptAndContinue}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đang giữ chỗ...
                      </>
                    ) : (
                      <>
                        Giữ chỗ &amp; kiểm tra ví
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
