"use client";

import React, { useCallback, useEffect, useState } from "react";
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

  const [agreedHash, setAgreedHash] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadInvite = useCallback(async () => {
    if (!sessionKnown) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = signedIn
        ? await escrowService.getInviteTerms(token)
        : await escrowService.getInvitePreview(token);
      setInvite(data);
      void escrowService.recordInviteOpen(token).catch(() => {});
    } catch (err) {
      setInvite(null);
      setLoadError(
        err instanceof Error
          ? err.message
          : "Không tải được thông tin lời mời giao dịch."
      );
    } finally {
      setLoading(false);
    }
  }, [sessionKnown, signedIn, token]);

  useEffect(() => {
    void loadInvite();
  }, [loadInvite]);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invite) return;
    if (agreedHash !== invite.hash) {
      setActionError("Vui lòng xác nhận đồng ý điều khoản trước khi giữ chỗ.");
      return;
    }
    setActionError(null);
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
      setActionError(
        err instanceof Error
          ? err.message
          : "Không thể chấp nhận lời mời. Có thể điều khoản vừa được cập nhật."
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
          title="Đang tải lời mời ký quỹ..."
          description="Đang đối chiếu điều khoản giao dịch từ máy chủ VPay."
        />
      </div>
    );
  }

  if (session.error || loadError || !invite) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
        <StateDisplay
          variant="expired"
          title="Không thể mở lời mời giao dịch"
          description={
            loadError ||
            session.error ||
            "Liên kết mời đã hết hạn, bị thu hồi hoặc giao dịch đã có người mua khác giữ chỗ."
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
  const isVndQuoted =
    (invite.pricingMode) === "VND_QUOTED";

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      {/* Top Verification Ribbon */}
      <div className="mb-6 flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface-low p-4 shadow-card md:flex-row md:items-center">
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge variant="emerald">
            <ShieldCheck className="h-3.5 w-3.5" />
            {invite.network} • {assetCode}
          </Badge>
          <span className="font-mono-tabular text-sm font-semibold text-vpay-ink">
            Deal #{invite.id}
          </span>
          <Badge variant="secondary" className="font-mono-tabular">
            Điều khoản v{invite.version}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-vpay-muted">
          <span>Hash:</span>
          <code className="font-mono-tabular rounded border border-border bg-surface-lowest px-2 py-0.5 font-semibold text-vpay-ink">
            {truncateMiddle(invite.hash, 8, 6)}
          </code>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void loadInvite()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Làm mới
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* Left Column: Terms & Seller Commitments */}
        <div className="space-y-6 lg:col-span-7">
          <Card className="rounded-xl">
            <CardContent className="space-y-3 p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="accent">Lời mời tham gia ký quỹ {assetCode}</Badge>
                <span className="text-xs text-vpay-muted">
                  Người bán:{" "}
                  <strong className="text-vpay-ink">{invite.sellerName}</strong>
                </span>
              </div>
              <h1 className="text-xl font-bold tracking-tight text-vpay-ink sm:text-2xl">
                {invite.title}
              </h1>
              <p className="text-sm leading-relaxed text-vpay-muted">
                Khoản {assetCode} của bạn sẽ được khóa vào hợp đồng thông minh Soroban trên
                Stellar và chỉ giải ngân sau khi giao hàng thành công và
                hoàn tất{" "}
                <strong className="text-vpay-ink">
                  {formatDurationVi(invite.inspection)}
                </strong>{" "}
                hậu kiểm.
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-xl">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <FileText className="h-4 w-4 text-vpay-emerald" />
                Thông số sản phẩm &amp; Cam kết của Người bán
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-5 text-sm">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-surface-low p-3.5">
                  <span className="text-[11px] font-medium text-vpay-muted">
                    Số lượng
                  </span>
                  <p className="mt-1 font-mono-tabular text-base font-bold text-vpay-ink">
                    {invite.quantity}
                  </p>
                </div>
                <div className="rounded-xl bg-surface-low p-3.5">
                  <span className="text-[11px] font-medium text-vpay-muted">
                    Hạn gửi hàng
                  </span>
                  <p className="mt-1 font-mono-tabular text-base font-bold text-vpay-ink">
                    {formatDurationVi(invite.ship_window)}
                  </p>
                </div>
                <div className="rounded-xl bg-surface-low p-3.5">
                  <span className="text-[11px] font-medium text-vpay-muted">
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
                  Điều kiện trả hàng &amp; hoàn tiền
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
                    Đăng nhập để xem đầy đủ thông tin hàng hóa và điều khoản.
                  </AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Sticky Summary & Accept / Connect */}
        <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-5">
          <Card className="rounded-xl shadow-elevated">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">
                Tổng quan ký quỹ &amp; Xác nhận giữ chỗ
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-vpay-muted">
                  1. Ký quỹ hợp đồng ({assetCode})
                </span>
                <span className="font-mono-tabular font-semibold text-vpay-ink">
                  {isVndQuoted && principalMinor === "0"
                    ? invite.indicativeFx?.indicativeUsdcMinor
                      ? `~${formatAssetFromBaseUnits(invite.indicativeFx.indicativeUsdcMinor, assetCode, { showUnit: true })} (khóa khi checkout)`
                      : "Khóa tỷ giá khi checkout"
                    : formatAssetFromBaseUnits(principalMinor, assetCode, {
                        showUnit: true,
                      })}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-vpay-muted">
                  2. Giá trị VND {vndInfo.mode === "locked" ? "(niêm yết)" : "(tham khảo)"}
                </span>
                <span className="font-mono-tabular font-semibold text-vpay-ink">
                  {vndInfo.vndAmount ? formatVndInteger(vndInfo.vndAmount) : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-vpay-muted">
                  3. Phí mạng Stellar (gas)
                </span>
                <span className="font-mono-tabular font-semibold text-vpay-ink">
                  Trả riêng bằng XLM
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-vpay-muted">Phí nền tảng VPay</span>
                <span className="font-mono-tabular font-semibold text-vpay-emerald">
                  {invite.fee} {assetCode} (0%)
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-vpay-muted">Thời hạn hậu kiểm</span>
                <span className="font-mono-tabular font-semibold text-vpay-ink">
                  {formatDurationVi(invite.inspection)}
                </span>
              </div>

              <Separator />

              <div className="flex items-baseline justify-between">
                <span className="text-sm font-bold text-vpay-ink">
                  Tổng giá trị bảo vệ
                </span>
                {isVndQuoted && principalMinor === "0" && vndInfo.vndAmount ? (
                  <div className="text-right">
                    <div className="font-mono-tabular text-lg font-bold text-vpay-ink">
                      {formatVndInteger(vndInfo.vndAmount)}
                    </div>
                    <div className="text-[11px] text-vpay-muted">
                      {invite.indicativeFx?.indicativeUsdcMinor
                        ? `≈ ${formatAssetFromBaseUnits(invite.indicativeFx.indicativeUsdcMinor, assetCode, { showUnit: true })} • Khóa khi checkout`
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
                  <Lock className="h-3.5 w-3.5 text-vpay-emerald" />
                  <span>Khóa {assetCode} trực tiếp trên hợp đồng Soroban</span>
                </div>
                <div className="flex items-center gap-2">
                  <Truck className="h-3.5 w-3.5 text-vpay-emerald" />
                  <span>Người bán gửi hàng trong {formatDurationVi(invite.ship_window)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-vpay-emerald" />
                  <span>Hậu kiểm {formatDurationVi(invite.inspection)} sau khi nhận</span>
                </div>
                <div className="flex items-center gap-2">
                  <Gavel className="h-3.5 w-3.5 text-vpay-emerald" />
                  <span>Bảo vệ khiếu nại &amp; trọng tài on-chain</span>
                </div>
                {!invite.ownOffer && (
                  <div className="flex items-start gap-2">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
                    <span>
                      Chuẩn bị ví Varial trên {invite.network === "PUBLIC" ? "Stellar Mainnet" : "Stellar Testnet"}.
                      {assetCode === "USDC"
                        ? " Ví cần kích hoạt và có đủ Circle USDC để ký quỹ, cùng XLM để trả phí mạng."
                        : " Ví cần đủ XLM cho khoản ký quỹ và phí mạng."}
                    </span>
                  </div>
                )}
              </div>

              {actionError && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription className="space-y-1.5 text-xs">
                    <p>{actionError}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setAgreedHash("");
                        void loadInvite();
                      }}
                      className="font-semibold underline"
                    >
                      Tải lại phiên bản điều khoản hiện tại
                    </button>
                  </AlertDescription>
                </Alert>
              )}

              {!session.user ? (
                <div className="space-y-3 pt-1">
                  <InviteSignInButton next={VPAY_ROUTES.JOIN_INVITE(token)} />
                  <Button variant="outline" size="sm" className="w-full" asChild>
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
                <Button variant="accent" size="lg" className="w-full" asChild>
                  <Link href={VPAY_ROUTES.CHECKOUT(invite.id)}>
                    Tiếp tục ký quỹ đơn đã giữ chỗ
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              ) : (
                <form onSubmit={handleAccept} className="space-y-4 pt-1">
                  <div className="flex items-start gap-2.5 rounded-xl border border-border bg-surface p-3">
                    <Checkbox
                      id="join-accept-terms"
                      checked={agreedHash === invite.hash}
                      onCheckedChange={(checked) =>
                        setAgreedHash(checked ? invite.hash : "")
                      }
                      className="mt-0.5"
                    />
                    <Label
                      htmlFor="join-accept-terms"
                      className="cursor-pointer text-xs leading-relaxed text-vpay-ink"
                    >
                      Tôi đã kiểm tra kỹ mô tả, cam kết và chấp nhận điều khoản
                      phiên bản <strong>v{invite.version}</strong>.
                    </Label>
                  </div>

                  <Button
                    type="submit"
                    variant="accent"
                    size="lg"
                    className="w-full"
                    disabled={submitting || agreedHash !== invite.hash}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đang giữ chỗ giao dịch...
                      </>
                    ) : (
                      <>
                        {session.user.email ? "Chấp nhận và chọn ví" : `Chấp nhận và tiếp tục ký nạp ${assetCode}`}
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </Button>

                  <Button variant="outline" size="sm" className="w-full" asChild>
                    <Link href={VPAY_ROUTES.JOIN_AGREEMENT(token)}>
                      Xem bản thỏa thuận đầy đủ (4 điều khoản)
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
