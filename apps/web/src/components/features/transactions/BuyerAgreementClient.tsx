"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Clock,
  FileCheck2,
  Gavel,
  Loader2,
  Lock,
  ShieldCheck,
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
import { StateDisplay } from "@/components/shared/StateDisplay";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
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
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import type { LiveInviteTerms } from "@/types/vpay";

interface BuyerAgreementClientProps {
  token: string;
}

export function BuyerAgreementClient({ token }: BuyerAgreementClientProps) {
  const router = useRouter();
  const session = useSession();
  const signedIn = Boolean(session.user);
  const sessionKnown = session.user !== undefined;
  const [invite, setInvite] = useState<LiveInviteTerms | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreeInspection, setAgreeInspection] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [requestMessage, setRequestMessage] = useState("");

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
      setRequestMessage("Đã gửi yêu cầu. Bạn có thể quay lại lời mời sau khi người bán cập nhật điều khoản.");
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "Chưa gửi được yêu cầu chỉnh điều khoản.");
    } finally {
      setRequesting(false);
    }
  }

  const loadInvite = useCallback(async () => {
    if (!sessionKnown) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = signedIn
        ? await escrowService.getInviteTerms(token)
        : await escrowService.getInvitePreview(token);
      setInvite(data);
      setAgreeTerms(false);
      setAgreeInspection(false);
      void escrowService.recordInviteOpen(token).catch(() => {});
    } catch (err) {
      setInvite(null);
      setLoadError(
        err instanceof Error
          ? err.message
          : "Không tải được văn bản thỏa thuận cho lời mời này."
      );
    } finally {
      setLoading(false);
    }
  }, [sessionKnown, signedIn, token]);

  useEffect(() => {
    void loadInvite();
  }, [loadInvite]);

  const handleAcceptAndContinue = async () => {
    if (!invite) return;
    if (!agreeTerms || !agreeInspection) {
      setErrorMsg(
        `Vui lòng đánh dấu đồng ý cả hai mục xác nhận thỏa thuận trước khi chuyển sang bước ký nạp ${getDealAsset(invite)}.`
      );
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const walletAddress = session.user?.email
        ? await session.connect(invite.buyerWallet ?? undefined)
        : session.user?.address ?? undefined;
      const deal = await escrowService.acceptInvite(token, {
        version: invite.version,
        hash: invite.hash,
        walletAddress,
      });
      router.push(VPAY_ROUTES.CHECKOUT(deal.id));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Không thể chấp nhận thỏa thuận. Vui lòng tải lại phiên bản mới nhất."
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
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <StateDisplay
          variant="expired"
          title="Không tìm thấy thỏa thuận cho mã mời"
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

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <div className="mb-6 flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface-lowest p-4 shadow-card md:flex-row md:items-center">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
          <Link
            href={VPAY_ROUTES.JOIN_INVITE(token)}
            className="inline-flex items-center gap-1 text-vpay-muted hover:text-vpay-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            1. Lời mời
          </Link>
          <span className="text-vpay-muted">/</span>
          <Badge variant="accent">2. Thỏa thuận giao dịch (v{invite.version})</Badge>
          <span className="text-vpay-muted">/</span>
          <span className="text-vpay-muted">3. Ký nạp {assetCode} (Soroban)</span>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono-tabular text-xs font-bold text-vpay-ink">
            Deal #{invite.id}
          </span>
          <Badge variant="emerald">{invite.network}</Badge>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          <Card>
            <CardHeader className="border-b border-border pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="emerald" className="gap-1">
                  <FileCheck2 className="h-3.5 w-3.5" />
                  Thỏa thuận ký quỹ điện tử • Hash {truncateMiddle(invite.hash, 6, 4)}
                </Badge>
                <span className="font-mono-tabular text-xs text-vpay-muted">
                  Phiên bản v{invite.version}
                </span>
              </div>
              <CardTitle className="mt-2 text-xl font-bold text-vpay-ink sm:text-2xl">
                Chấp nhận thỏa thuận giao dịch #{invite.id}
              </CardTitle>
              <p className="text-sm text-vpay-muted">
                Rà soát toàn bộ cam kết hàng hóa, giá trị VND / {assetCode} và thời hạn hậu
                kiểm trước khi giữ chỗ và ký nạp {assetCode} bằng Varial.
              </p>
            </CardHeader>

            <CardContent className="space-y-5 pt-5">
              <div className="space-y-2 rounded-xl border border-border bg-surface-low/60 p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-vpay-ink">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">
                    1
                  </span>
                  Hàng hóa &amp; Cam kết của Người bán ({invite.sellerName})
                </h2>
                {invite.sellerCompletedDeals != null && (
                  <p className="pl-7 text-xs text-vpay-muted">
                    {invite.sellerCompletedDeals} giao dịch bán đã quyết toán có phân bổ cho người bán trên VPay Testnet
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
                          <a href={escrowService.getInviteProductUrl(token, file.id)} className="break-words font-medium underline">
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

              <div className="space-y-2 rounded-xl border border-border bg-surface-low/60 p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-vpay-ink">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">
                    2
                  </span>
                  Giá trị {assetCode} khóa ký quỹ, Quy đổi VND &amp; Phí
                </h2>
                <div className="grid gap-2 pl-7 text-xs sm:grid-cols-3">
                  <div className="rounded-lg bg-surface-lowest p-3">
                    <span className="text-vpay-muted">1. Ký quỹ Soroban ({assetCode}):</span>
                    <div className="mt-1 font-mono-tabular text-sm font-bold text-vpay-ink">
                      {isVndQuoted && principalMinor === "0"
                        ? invite.indicativeFx?.indicativeUsdcMinor
                          ? `~${formatAssetFromBaseUnits(invite.indicativeFx.indicativeUsdcMinor, assetCode, { showUnit: true })}`
                          : "Khóa tỷ giá khi checkout"
                        : formatAssetFromBaseUnits(principalMinor, assetCode, {
                            showUnit: true,
                          })}
                    </div>
                  </div>
                  <div className="rounded-lg bg-surface-lowest p-3">
                    <span className="text-vpay-muted">
                      2. Giá trị VND {vndInfo.mode === "locked" ? "(niêm yết)" : "(tham khảo)"}:
                    </span>
                    <div className="mt-1 font-mono-tabular text-sm font-bold text-vpay-ink">
                      {vndInfo.vndAmount ? formatVndInteger(vndInfo.vndAmount) : "—"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-surface-lowest p-3">
                    <span className="text-vpay-muted">3. Phí nền tảng &amp; gas:</span>
                    <div className="mt-1 font-mono-tabular text-xs font-bold text-vpay-emerald">
                      {invite.fee} {assetCode} • Gas mạng trả bằng XLM
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-border bg-surface-low/60 p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-vpay-ink">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">
                    3
                  </span>
                  Khóa tiền on-chain &amp; Thời hạn gửi hàng
                </h2>
                <ul className="space-y-1.5 pl-7 text-xs leading-relaxed text-vpay-muted">
                  <li className="flex items-start gap-2">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
                    <span>
                      {assetCode} được giữ độc lập trong hợp đồng thông minh Soroban và
                      chỉ giải ngân khi hoàn tất giao dịch hoặc theo phán quyết
                      trọng tài.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Truck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
                    <span>
                      Người bán có{" "}
                      <strong className="text-vpay-ink">
                        {formatDurationVi(invite.ship_window)}
                      </strong>{" "}
                      sau khi Funded để bàn giao hàng. Trước khi bàn giao, người
                      mua có thể gửi lệnh <code>request_cancel</code>.
                    </span>
                  </li>
                </ul>
              </div>

              <div className="space-y-2 rounded-xl border border-border bg-surface-low/60 p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-vpay-ink">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">
                    4
                  </span>
                  Cửa sổ hậu kiểm {formatDurationVi(invite.inspection)} &amp; Điều kiện trả hàng
                </h2>
                <ul className="space-y-1.5 pl-7 text-xs leading-relaxed text-vpay-muted">
                  <li className="flex items-start gap-2">
                    <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
                    <span>
                      Sau mốc Delivered, người mua có{" "}
                      <strong className="text-vpay-ink">
                        {formatDurationVi(invite.inspection)}
                      </strong>{" "}
                      để kiểm tra hàng và ký <code>release</code> hoặc{" "}
                      <code>dispute</code>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Gavel className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
                    <span>
                      Chính sách trả hàng ({formatDurationVi(invite.return_window)}):{" "}
                      {invite.returnTerms}
                    </span>
                  </li>
                </ul>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-4">
          <Card className="shadow-elevated">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">
                Xác nhận thỏa thuận &amp; Giữ chỗ
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-vpay-muted">Người bán</span>
                  <span className="font-semibold text-vpay-ink">
                    {invite.sellerName}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-vpay-muted">Phiên bản điều khoản</span>
                  <span className="font-mono-tabular font-semibold text-vpay-ink">
                    v{invite.version}
                  </span>
                </div>
                <Separator />
                <div className="flex items-baseline justify-between">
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
                          ? `≈ ${formatAssetFromBaseUnits(invite.indicativeFx.indicativeUsdcMinor, assetCode, { showUnit: true })} • Khóa khi checkout`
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
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription className="text-xs">{errorMsg}</AlertDescription>
                </Alert>
              )}

              {signedIn && !invite.ownOffer && (
                <details className="space-y-3 rounded-lg border border-border p-3 text-sm">
                  <summary className="cursor-pointer font-medium">Đề nghị người bán chỉnh điều khoản</summary>
                  <form className="space-y-2" onSubmit={(event) => void handleTermsRequest(event)}>
                    <Label htmlFor="terms-request">Nội dung cần chỉnh</Label>
                    <Textarea id="terms-request" name="content" maxLength={1500} required />
                    <Button type="submit" size="sm" variant="outline" disabled={requesting}>Gửi yêu cầu</Button>
                  </form>
                  {requestMessage && <p role="status">{requestMessage}</p>}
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
                    Tiếp tục ký quỹ đơn đã giữ chỗ
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              ) : (
                <>
                  <div className="space-y-2.5 rounded-xl border border-border bg-surface-low p-3.5">
                    <div className="flex items-start gap-2.5">
                      <Checkbox
                        id="agree-terms-full"
                        checked={agreeTerms}
                        onCheckedChange={(v) => {
                          setAgreeTerms(v === true);
                          if (v) setErrorMsg(null);
                        }}
                        className="mt-0.5"
                      />
                      <Label
                        htmlFor="agree-terms-full"
                        className="cursor-pointer text-xs leading-relaxed text-vpay-ink"
                      >
                        Tôi chấp nhận đầy đủ cam kết &amp; điều khoản phiên bản{" "}
                        <strong>v{invite.version}</strong>.
                      </Label>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <Checkbox
                        id="agree-inspection-full"
                        checked={agreeInspection}
                        onCheckedChange={(v) => {
                          setAgreeInspection(v === true);
                          if (v) setErrorMsg(null);
                        }}
                        className="mt-0.5"
                      />
                      <Label
                        htmlFor="agree-inspection-full"
                        className="cursor-pointer text-xs leading-relaxed text-vpay-ink"
                      >
                        Tôi hiểu quy trình giữ chỗ và cửa sổ hậu kiểm{" "}
                        {formatDurationVi(invite.inspection)}.
                      </Label>
                    </div>
                  </div>

                  {session.user?.tradingRestricted && (
                    <Alert><AlertDescription>Tài khoản đang bị hạn chế tham gia giao dịch mới.</AlertDescription></Alert>
                  )}
                  <Button
                    type="button"
                    variant="accent"
                    size="lg"
                    className="w-full"
                    disabled={submitting || !agreeTerms || !agreeInspection || session.user?.tradingRestricted}
                    onClick={handleAcceptAndContinue}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đang giữ chỗ...
                      </>
                    ) : (
                      <>
                        {session.user.email ? "Chấp nhận và chọn ví" : `Chấp nhận và tiếp tục ký nạp ${assetCode}`}
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </Button>
                </>
              )}

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-vpay-muted">
                <ShieldCheck className="h-3.5 w-3.5 text-vpay-emerald" />
                <span>Khớp đúng hash {truncateMiddle(invite.hash, 6, 4)}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
