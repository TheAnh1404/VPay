"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  Lock,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useOptionalAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { PayoutSplitSummary } from "@/components/shared/PayoutSplitSummary";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  canUserOpenDispute,
  canUserUploadEvidence,
  getDealAsset,
  getDealPrincipalMinor,
  getDealRoleForAddress,
  getDealVndInfo,
  shortenAddress,
} from "@/components/features/transactions/transaction-helpers";
import { errorMessage, isNotFoundError } from "@/lib/errors";
import {
  formatDurationVi,
  formatUnixTimestampVi,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { phaseLabel, TERMS } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import type { LiveOrder } from "@/types/vpay";

interface InspectionClientProps {
  txId: string;
}

export function InspectionClient({ txId }: InspectionClientProps) {
  const router = useRouter();
  const session = useOptionalAccount();
  const user = session?.user;
  const { pushToast } = useToast();

  const [order, setOrder] = useState<LiveOrder | null>(null);
  const wallet = walletForDeal(user, order);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [nowUnix, setNowUnix] = useState(() => Math.floor(Date.now() / 1000));

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [releaseHash, setReleaseHash] = useState("");

  const loadDeal = useCallback(async () => {
    setError(null);
    try {
      const data = await escrowService.getDeal(txId);
      setOrder(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [txId]);

  useEffect(() => {
    setLoading(true);
    void loadDeal();
  }, [loadDeal]);

  useEffect(() => {
    if (order?.phase === "ReturnInspect") {
      router.replace(VPAY_ROUTES.APP_DISPUTE_RETURN_INSPECT(order.id));
    }
  }, [order, router]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowUnix(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleRelease = async () => {
    if (!order || !wallet) return;
    setReleasing(true);
    setActionError("");
    setNotice("");
    try {
      const res = await escrowService.invokeAction(order.id, wallet, {
        action: "release",
        confirm: true,
      });
      setReleaseHash(res.hash);
      setConfirmOpen(false);
      await loadDeal();
      const msg =
        "Đã ký xác nhận giải ngân cho người bán. Theo dõi xác nhận cuối cùng trong mục Biên nhận.";
      setNotice(msg);
      pushToast({
        title: `Đã gửi lệnh ${TERMS.RELEASE.toLowerCase()}`,
        description: msg,
        tone: "emerald",
      });
    } catch (err) {
      const msg = errorMessage(err, "Không thể ký lệnh giải ngân.");
      setActionError(msg);
      setConfirmOpen(false);
      pushToast({
        title: "Chưa hoàn tất giải ngân",
        description: msg,
        tone: "destructive",
      });
    } finally {
      setReleasing(false);
    }
  };

  const handleUploadEvidence = async (file: File) => {
    if (!order) return;
    setActionError("");
    setNotice("");
    if (file.size > 5 * 1024 * 1024) {
      setActionError("Tệp vượt quá giới hạn 5 MiB.");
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
      });
      await loadDeal();
      const msg = `Đã nộp bằng chứng kiểm tra "${file.name}".`;
      setNotice(msg);
      pushToast({ title: "Đã tải bằng chứng", description: msg, tone: "emerald" });
    } catch (err) {
      setActionError(errorMessage(err, "Không thể tải lên bằng chứng."));
    } finally {
      setUploading(false);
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
          title={`Không tìm thấy giao dịch #${txId}`}
          description={
            error
              ? errorMessage(error, "Giao dịch không tồn tại.")
              : "Giao dịch không tồn tại."
          }
          actionLabel="Về danh sách giao dịch"
          actionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
        />
      );
    }
    return (
      <StateDisplay
        variant="error"
        title="Không thể tải phiên hậu kiểm"
        description={errorMessage(error, "Đã xảy ra lỗi khi tải thông tin hậu kiểm.")}
        onAction={() => {
          setLoading(true);
          void loadDeal();
        }}
        secondaryActionLabel="Về danh sách giao dịch"
        secondaryActionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
      />
    );
  }

  if (order.phase === "ReturnInspect") {
    return (
      <StateDisplay
        variant="loading"
        title="Đang chuyển sang trang kiểm tra hàng hoàn…"
        description="Hồ sơ kiểm tra hàng hoàn được quản lý thống nhất trong phòng khiếu nại."
        actionLabel="Mở kiểm tra hàng hoàn ngay"
        actionHref={VPAY_ROUTES.APP_DISPUTE_RETURN_INSPECT(order.id)}
      />
    );
  }

  const role = getDealRoleForAddress(order, wallet);
  const isBuyer = role === "BUYER";
  const isSeller = role === "SELLER";
  const canRelease = isBuyer && order.phase === "Inspecting";
  const canDispute = canUserOpenDispute(order, wallet, nowUnix);
  const canUpload = canUserUploadEvidence(order, wallet);
  const countdown = order.deadline
    ? getUnixCountdownParts(order.deadline)
    : null;
  const principalMinor = getDealPrincipalMinor(order);
  const assetCode = getDealAsset(order);
  const vndInfo = getDealVndInfo(order);
  const roleHeading = isBuyer
    ? "Hậu kiểm hàng hóa & Xác nhận giải ngân"
    : isSeller
      ? "Theo dõi người mua hậu kiểm"
      : "Thông tin phiên hậu kiểm";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-vpay-muted">
          <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
            Tổng quan
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link
            href={VPAY_ROUTES.APP_TX_DETAIL(order.id)}
            className="font-mono-tabular hover:text-vpay-ink"
          >
            #{truncateMiddle(order.id, 7, 5)}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-semibold text-vpay-ink">
            {TERMS.INSPECTION} hàng hóa
          </span>
        </div>

        <Button asChild size="sm" variant="outline" className="min-h-9">
          <Link href={VPAY_ROUTES.APP_TX_DETAIL(order.id)}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Quay lại chi tiết đơn
          </Link>
        </Button>
      </div>

      {/* Countdown Banner */}
      <div className="rounded-xl bg-primary p-6 text-white shadow-elevated">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={order.phase} />
              <Badge variant="outline" className="border-white/20 text-white">
                {TERMS.INSPECTION} {formatDurationVi(order.terms.inspection)}
              </Badge>
            </div>
            <h2 className="text-xl font-bold sm:text-2xl">
              {roleHeading}: {order.terms.title}
            </h2>
            <p className="text-xs text-white/80">
              {isBuyer
                ? "Kiểm tra hàng theo đúng cam kết. Xác nhận giải ngân sớm khi hài lòng hoặc mở khiếu nại trước khi hết hạn."
                : `Đang chờ người mua kiểm tra hàng trong ${formatDurationVi(order.terms.inspection)}. Nếu hết hạn không khiếu nại, tiền sẽ tự động giải ngân cho bạn.`}
            </p>
          </div>

          <div className="shrink-0 rounded-xl bg-white/10 px-5 py-3 text-right">
            <div className="flex items-center justify-end gap-1.5 text-[11px] uppercase tracking-wider text-white/75">
              <Clock className="h-3.5 w-3.5" />
              Thời gian hậu kiểm còn lại
            </div>
            <div className="mt-1 font-mono-tabular text-2xl font-bold text-vpay-lime">
              {countdown
                ? countdown.expired
                  ? "Đã hết hạn"
                  : countdown.label
                : "—"}
            </div>
            {order.deadline > 0 && (
              <div className="mt-0.5 text-[11px] text-white/70">
                Hạn chót: {formatUnixTimestampVi(order.deadline)}
              </div>
            )}
          </div>
        </div>
      </div>

      {notice && (
        <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
          <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
          <AlertTitle>Thao tác đã ghi nhận</AlertTitle>
          <AlertDescription className="space-y-2 text-xs">
            <p>{notice}</p>
            {releaseHash && <StellarTxBadge hash={releaseHash} label="Tx" />}
          </AlertDescription>
        </Alert>
      )}

      {actionError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs">{actionError}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Commitments & Evidence */}
        <div className="space-y-6 lg:col-span-7">
          <Card>
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                Cam kết đối chiếu khi nhận hàng
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-4 text-sm">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Tình trạng cam kết
                </div>
                <p className="mt-1 text-vpay-ink">
                  {order.terms.condition || "Theo mô tả hợp đồng"}
                </p>
              </div>
              <div className="rounded-lg bg-surface-low p-3.5 text-xs">
                <div className="font-bold text-vpay-ink">Cam kết người bán</div>
                <p className="mt-1 whitespace-pre-wrap text-vpay-muted">
                  {order.terms.commitments}
                </p>
              </div>
              <div className="rounded-lg bg-surface-low p-3.5 text-xs">
                <div className="font-bold text-vpay-ink">Điều kiện trả hàng</div>
                <p className="mt-1 whitespace-pre-wrap text-vpay-muted">
                  {order.terms.returnTerms}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">
                Chứng cứ kiểm tra &amp; mở hộp ({order.evidence.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-xs">
              {order.evidence.length === 0 ? (
                <p className="text-vpay-muted">Chưa có chứng cứ nào.</p>
              ) : (
                order.evidence.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-low p-3"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-vpay-ink">
                        {ev.name}
                      </div>
                      <div className="font-mono-tabular text-[11px] text-vpay-muted">
                        {shortenAddress(ev.actor)} • {formatUnixTimestampVi(ev.at)}
                      </div>
                    </div>
                    <Button asChild size="sm" variant="outline" className="min-h-9">
                      <a
                        href={escrowService.getEvidenceDownloadUrl(
                          order.id,
                          ev.id
                        )}
                      >
                        <Download className="h-3.5 w-3.5" />
                        Tải
                      </a>
                    </Button>
                  </div>
                ))
              )}

              {canUpload && (
                <label className="flex cursor-pointer flex-col gap-2 rounded-lg border border-dashed border-border p-3">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-vpay-ink">
                    <Upload className="h-4 w-4 text-vpay-emerald" />
                    {uploading
                      ? "Đang tải lên..."
                      : "Nộp ảnh/video mở hộp (PNG, JPEG, PDF, WebM ≤5 MiB)"}
                  </span>
                  <Input
                    type="file"
                    disabled={uploading}
                    accept="image/png,image/jpeg,application/pdf,video/webm"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void handleUploadEvidence(f);
                    }}
                  />
                </label>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Decision / Action Box */}
        <div className="space-y-4 lg:col-span-5">
          <Card className="shadow-elevated">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Lock className="h-4 w-4 text-vpay-emerald" />
                Quyết định hậu kiểm
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-vpay-muted">
                  Số {getDealAsset(order)} đang khóa
                </span>
                <EscrowAmount
                  amount={
                    order.financial.lockedMinor ||
                    order.financial.lockedStroops ||
                    getDealPrincipalMinor(order)
                  }
                  asset={getDealAsset(order)}
                  vndAmount={getDealVndInfo(order).vndAmount}
                  vndLabelMode={getDealVndInfo(order).mode}
                  size="lg"
                  className="items-end"
                />
              </div>

              {canRelease ? (
                <div className="space-y-3">
                  <Button
                    type="button"
                    variant="accent"
                    size="lg"
                    className="w-full"
                    disabled={releasing}
                    onClick={() => setConfirmOpen(true)}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {`Hàng đúng cam kết — ${TERMS.RELEASE} ${assetCode}`}
                  </Button>
                  <p className="text-[11px] leading-relaxed text-vpay-muted">
                    Thao tác này sẽ mở {TERMS.VARIAL_WALLET} để xác nhận chuyển toàn bộ tiền ký quỹ cho người bán và không thể đảo ngược.
                  </p>
                </div>
              ) : (
                <Alert variant="info">
                  <AlertDescription className="text-xs">
                    {order.phase === "Inspecting"
                      ? "Chỉ Người mua mới có thể xác nhận giải ngân sớm trong thời gian hậu kiểm."
                      : `Giao dịch hiện đang ở trạng thái: ${phaseLabel(order.phase)}.`}
                  </AlertDescription>
                </Alert>
              )}

              {canDispute && (
                <div className="border-t border-border pt-4">
                  <p className="mb-2 text-xs text-vpay-muted">
                    Phát hiện sản phẩm lỗi, sai mô tả hoặc thiếu phụ kiện?
                  </p>
                  <Button
                    asChild
                    variant="destructive"
                    className="w-full"
                  >
                    <Link href={VPAY_ROUTES.APP_DISPUTE_NEW(order.id)}>
                      <AlertTriangle className="h-4 w-4" />
                      Mở khiếu nại &amp; khóa giải ngân
                    </Link>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        tone="financial"
        title={`Xác nhận ${TERMS.RELEASE.toLowerCase()} cho người bán`}
        description="Hành động này chuyển toàn bộ khoản tiền ký quỹ cho người bán và kết thúc giao dịch."
        confirmLabel={`Ký xác nhận ${TERMS.RELEASE.toLowerCase()}`}
        busy={releasing}
        acknowledgeLabel="Tôi đã kiểm tra hàng hóa đúng cam kết và hiểu rằng thao tác giải ngân không thể hoàn tác."
        onConfirm={handleRelease}
      >
        <PayoutSplitSummary
          asset={assetCode}
          totalBaseUnits={principalMinor}
          buyerBaseUnits="0"
          vndTotal={vndInfo.mode === "locked" ? vndInfo.vndAmount : null}
          fxRateNum={order.activeQuote?.fxRateNum ?? order.indicativeFx?.fxRateNum}
          fxRateDen={order.activeQuote?.fxRateDen ?? order.indicativeFx?.fxRateDen}
        />
      </ConfirmActionDialog>
    </div>
  );
}
