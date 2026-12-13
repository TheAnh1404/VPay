"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Link2,
  PlusCircle,
  Printer,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  buildQrSvgString,
  generateQrMatrix,
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
  loadInviteToken,
  saveInviteToken,
  shortenAddress,
} from "@/components/features/transactions/transaction-helpers";
import { errorMessage, isNotFoundError } from "@/lib/errors";
import {
  formatDurationVi,
  formatUnixTimestampVi,
  truncateMiddle,
} from "@/lib/formatters";
import { useToast } from "@/components/ui/toast";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import type { LiveOrder } from "@/types/vpay";

interface SellerInviteShareProps {
  txId: string;
  initialToken?: string;
}

export function SellerInviteShare({
  txId,
  initialToken = "",
}: SellerInviteShareProps) {
  const { pushToast } = useToast();
  const [order, setOrder] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [token, setToken] = useState("");
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);
  const [rotateError, setRotateError] = useState("");
  const [rotateNotice, setRotateNotice] = useState("");
  const [targetEmail, setTargetEmail] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  const loadDeal = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, share] = await Promise.all([
        escrowService.getDeal(txId),
        escrowService.getSellerInvite(txId),
      ]);
      setOrder(data);
      const cached = initialToken || loadInviteToken(data.seller, data.id);
      if (!share.invitation && share.requiresOriginalLink && cached) {
        const restored = await escrowService.restoreSellerInvite(txId, cached).catch(() => null);
        setToken(restored?.invitation ?? "");
      } else {
        setToken(share.invitation ?? "");
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [txId, initialToken]);

  useEffect(() => {
    void loadDeal();
  }, [loadDeal]);

  const invitePath = token ? VPAY_ROUTES.JOIN_INVITE(token) : "";
  const fullInviteUrl =
    token && origin ? `${origin}${invitePath}` : invitePath;

  const qrMatrix = useMemo(() => {
    if (!fullInviteUrl) return null;
    return generateQrMatrix(fullInviteUrl);
  }, [fullInviteUrl]);

  const handleCopy = async () => {
    if (!fullInviteUrl) return;
    try {
      await navigator.clipboard.writeText(fullInviteUrl);
      setCopied(true);
      pushToast({
        title: "Đã sao chép liên kết mời",
        tone: "emerald",
        durationMs: 2500,
      });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const executeRotateInvite = async () => {
    if (!order) return;
    const cleanedEmail = targetEmail.trim();
    setRotating(true);
    setRotateError("");
    setRotateNotice("");
    try {
      const res = await escrowService.rotateInvite(order.id, cleanedEmail);
      setToken(res.invitation);
      saveInviteToken(order.seller, order.id, res.invitation);
      setConfirmRotateOpen(false);
      await loadDeal();
      if (cleanedEmail) {
        const msg = `Đã tạo liên kết mời riêng và gửi thông báo lời mời tới tài khoản có email ${cleanedEmail}.`;
        setRotateNotice(msg);
        pushToast({
          title: "Đã gửi thông báo lời mời",
          description: msg,
          tone: "emerald",
        });
      } else {
        const msg = "Đã tạo liên kết mời mới.";
        setRotateNotice(msg);
        pushToast({
          title: "Đã đổi liên kết mời",
          description: msg,
          tone: "emerald",
        });
      }
    } catch (err) {
      setRotateError(errorMessage(err, "Không thể cấp lại liên kết mời."));
      setConfirmRotateOpen(false);
    } finally {
      setRotating(false);
    }
  };

  const handleRotateInvite = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!order) return;
    if (order.phase === "Reserved") {
      setConfirmRotateOpen(true);
      return;
    }
    void executeRotateInvite();
  };

  const handleDownloadQr = () => {
    if (!fullInviteUrl || !order) return;
    const svg = buildQrSvgString(fullInviteUrl);
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vpay-invite-${order.id}.svg`;
    a.click();
    URL.revokeObjectURL(url);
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
              ? errorMessage(error, "Giao dịch không tồn tại hoặc bạn không có quyền xem.")
              : "Giao dịch không tồn tại hoặc bạn không có quyền xem."
          }
          actionLabel="Về danh sách giao dịch"
          actionHref={VPAY_ROUTES.APP_TRANSACTIONS("selling")}
        />
      );
    }
    return (
      <StateDisplay
        variant="error"
        title="Không thể tải lời mời giao dịch"
        description={errorMessage(error, "Đã xảy ra lỗi khi tải liên kết mời.")}
        onAction={() => void loadDeal()}
        secondaryActionLabel="Về danh sách giao dịch"
        secondaryActionHref={VPAY_ROUTES.APP_TRANSACTIONS("selling")}
      />
    );
  }

  const canRotate = ["AwaitingBuyer", "Reserved"].includes(order.phase);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Breadcrumb & Status */}
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-vpay-muted">
          <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
            Tổng quan
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link
            href={VPAY_ROUTES.APP_TRANSACTIONS("selling")}
            className="hover:text-vpay-ink"
          >
            {TERMS.SELLER_ORDER}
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
            Chia sẻ lời mời người mua
          </span>
        </div>

        <StatusBadge status={order.phase} />
      </div>

      {/* Safety Banner */}
      <Alert variant="warning">
        <AlertTriangle className="h-5 w-5" />
        <AlertTitle>
          Quy tắc an toàn: CHƯA đóng gói hoặc gửi hàng ở bước này!
        </AlertTitle>
        <AlertDescription className="mt-1 text-xs leading-relaxed">
          Chỉ tiến hành khai vận đơn và giao hàng khi trạng thái giao dịch
          chuyển sang <strong>Đã ký quỹ</strong> trên hệ thống.
        </AlertDescription>
      </Alert>

      {/* Link + QR Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="flex flex-col justify-between lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-container text-vpay-ink">
                <Link2 className="h-4 w-4" />
              </span>
              <div>
                <CardTitle className="text-base">
                  Liên kết mời người mua
                </CardTitle>
                <p className="text-xs text-vpay-muted">
                  Người mua mở liên kết này để xem điều khoản và nạp {getDealAsset(order)}
                </p>
              </div>
            </div>
            <Badge variant="secondary">v{order.version}</Badge>
          </CardHeader>

          <CardContent className="flex flex-1 flex-col justify-between space-y-5 pt-5">
            {token ? (
              <div className="space-y-3">
                <label
                  htmlFor="invite-link-input"
                  className="text-xs font-semibold text-vpay-muted"
                >
                  Đường dẫn tham gia (
                  <code className="rounded bg-surface-container px-1 py-0.5 font-mono-tabular text-vpay-ink">
                    /join/&lt;token&gt;
                  </code>
                  )
                </label>
                <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-low p-1.5">
                  <Input
                    id="invite-link-input"
                    readOnly
                    value={fullInviteUrl}
                    onFocus={(e) => e.target.select()}
                    className="border-0 bg-transparent font-mono-tabular text-xs font-semibold shadow-none focus-visible:ring-0"
                  />
                  <Button
                    type="button"
                    variant="accent"
                    onClick={() => void handleCopy()}
                    className="shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check className="h-4 w-4" />
                        Đã chép
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        Sao chép
                      </>
                    )}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <Link
                    href={invitePath}
                    className="inline-flex items-center gap-1.5 font-semibold text-vpay-emerald hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Mở trang xem thử của Người mua
                  </Link>
                  {copied && (
                    <span className="font-medium text-vpay-emerald">
                      Đã sao chép liên kết vào bộ nhớ tạm!
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <Alert variant="info">
                <CheckCircle2 className="h-4 w-4" />
                <AlertTitle>
                  Không có liên kết mời đang sử dụng được
                </AlertTitle>
                <AlertDescription className="text-xs">
                  {canRotate
                    ? "Bạn có thể cấp liên kết mới nếu link cũ đã hết hạn hoặc chỉ còn lưu trên thiết bị cũ."
                    : "Giao dịch đã qua giai đoạn chờ người mua tham gia."}
                </AlertDescription>
              </Alert>
            )}

            {rotateError && (
              <Alert variant="destructive">
                <AlertDescription className="text-xs">
                  {rotateError}
                </AlertDescription>
              </Alert>
            )}

            {rotateNotice && (
              <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
                <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
                  {rotateNotice}
                </AlertDescription>
              </Alert>
            )}

            <form className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-4"
              onSubmit={(event) => void handleRotateInvite(event)}>
              <div className="flex items-center gap-2 text-xs text-vpay-muted">
                <Clock className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Đổi liên kết sẽ hủy mã cũ và giải phóng lượt giữ chỗ hiện tại (nếu có).
                </span>
              </div>
              {order.inviteRestricted && token && (
                <p className="w-full text-xs text-vpay-muted">Liên kết hiện tại dành cho một email đã xác minh.</p>
              )}
              {canRotate && (
                <div className="flex w-full flex-wrap items-end gap-3">
                  <div className="min-w-[220px] flex-1 space-y-1">
                    <Label htmlFor="target-invite-email" className="flex items-center gap-1.5">
                      <Bell className="h-3.5 w-3.5 text-vpay-emerald" />
                      Email người mua (tùy chọn)
                    </Label>
                    <Input
                      id="target-invite-email"
                      type="email"
                      maxLength={254}
                      placeholder="vd: nguoimua@example.com"
                      value={targetEmail}
                      onChange={(event) => setTargetEmail(event.target.value)}
                    />
                    <p className="text-xs text-vpay-muted">
                      Nhập email để gửi lời mời trực tiếp vào mục Thông báo của tài khoản đó (và email nếu đã bật). Để trống nếu lời mời dành cho bất kỳ ai có liên kết.
                    </p>
                  </div>
                  <Button
                    type="submit"
                    variant={targetEmail.trim() ? "default" : "outline"}
                    size="sm"
                    className="min-h-9"
                    disabled={rotating}
                  >
                    {targetEmail.trim() ? (
                      <Send className={`h-4 w-4 ${rotating ? "animate-pulse" : ""}`} />
                    ) : (
                      <RefreshCw className={`h-4 w-4 ${rotating ? "animate-spin" : ""}`} />
                    )}
                    {targetEmail.trim()
                      ? "Gửi lời mời vào thông báo"
                      : token
                        ? "Đổi liên kết mời mới"
                        : "Tạo liên kết mời mới"}
                  </Button>
                </div>
              )}
            </form>
          </CardContent>
        </Card>

        {/* Right: Scannable SVG QR Code */}
        <Card className="flex flex-col items-center justify-between text-center lg:col-span-5">
          <CardContent className="flex w-full flex-col items-center justify-between gap-4 p-6">
            <div className="flex w-full items-center justify-between">
              <Badge variant="accent" className="uppercase">
                Mã QR Tham gia
              </Badge>
              <span className="inline-flex items-center gap-1 text-xs text-vpay-muted">
                <QrCode className="h-3.5 w-3.5" />
                Quét mở{" "}
                <code className="rounded bg-surface-container px-1 py-0.5 font-mono-tabular text-vpay-ink">
                  /join/...
                </code>
              </span>
            </div>

            {qrMatrix ? (
              <div className="rounded-xl border border-border bg-white p-4 shadow-card">
                <svg
                  className="h-44 w-44"
                  viewBox={`0 0 ${qrMatrix.length + 8} ${qrMatrix.length + 8}`}
                  xmlns="http://www.w3.org/2000/svg"
                  shapeRendering="crispEdges"
                  aria-label={`Mã QR mời tham gia giao dịch ${order.id}`}
                >
                  <rect
                    width={qrMatrix.length + 8}
                    height={qrMatrix.length + 8}
                    fill="#ffffff"
                  />
                  <g fill="#161c24">
                    {qrMatrix.map((row, r) =>
                      row.map((dark, c) =>
                        dark ? (
                          <rect
                            key={`${r}-${c}`}
                            x={c + 4}
                            y={r + 4}
                            width={1}
                            height={1}
                          />
                        ) : null
                      )
                    )}
                  </g>
                </svg>
              </div>
            ) : (
              <div className="flex h-44 w-44 items-center justify-center rounded-xl border border-dashed border-border bg-surface-low p-4 text-xs text-vpay-muted">
                Cần tạo liên kết mời mới để sinh mã QR
              </div>
            )}

            <div className="space-y-1">
              <div className="text-sm font-bold text-vpay-ink">
                QR mở thỏa thuận giao dịch
              </div>
              <p className="text-[11px] text-vpay-muted">
                Không phải mã chuyển tiền trực tiếp — người mua kiểm tra điều
                khoản và ký trên ví Varial.
              </p>
            </div>

            <div className="flex w-full items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                disabled={!qrMatrix}
                onClick={handleDownloadQr}
              >
                <Download className="h-4 w-4" />
                Tải SVG QR
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={!qrMatrix}
                onClick={() => window.print()}
              >
                <Printer className="h-4 w-4" />
                In
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Deal Terms Summary */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-5 w-5 text-vpay-emerald" />
            Tóm tắt điều khoản giao dịch
          </CardTitle>
          <span className="font-mono-tabular text-xs text-vpay-muted">
            Tạo lúc {formatUnixTimestampVi(order.created)}
          </span>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 pt-5 md:grid-cols-3">
          <div className="rounded-xl bg-surface-low p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
              Hàng hóa
            </div>
            <div className="mt-1 text-sm font-bold text-vpay-ink">
              {order.terms.title}
            </div>
            <div className="mt-1 text-xs text-vpay-muted">
              Số lượng: {order.terms.quantity} •{" "}
              {order.terms.condition || "Theo mô tả"}
            </div>
          </div>

          <div className="rounded-xl bg-surface-low p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
              Giá trị ký quỹ
            </div>
            <EscrowAmount
              amount={getDealPrincipalMinor(order)}
              asset={getDealAsset(order)}
              vndAmount={getDealVndInfo(order).vndAmount}
              vndLabelMode={getDealVndInfo(order).mode}
              size="lg"
              className="mt-1"
              showNetwork
            />
          </div>

          <div className="rounded-xl bg-surface-low p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
              Người mua &amp; Thời hạn
            </div>
            <div className="mt-1 font-mono-tabular text-sm font-bold text-vpay-ink">
              {order.buyer
                ? shortenAddress(order.buyer)
                : "Chưa có người mua giữ chỗ"}
            </div>
            <div className="mt-1 text-xs text-vpay-muted">
              Hậu kiểm {formatDurationVi(order.terms.inspection)} • Gửi hàng{" "}
              {formatDurationVi(order.terms.ship_window)}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Bottom Links */}
      <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
        <Link
          href={VPAY_ROUTES.APP_TX_NEW}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-vpay-muted hover:text-vpay-ink"
        >
          <PlusCircle className="h-4 w-4" />
          Tạo thêm giao dịch mới
        </Link>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button asChild variant="outline">
            <Link href={VPAY_ROUTES.APP_TRANSACTIONS("selling")}>
              Về danh sách {TERMS.SELLER_ORDER.toLowerCase()}
            </Link>
          </Button>
          <Button asChild variant="default">
            <Link href={VPAY_ROUTES.APP_TX_DETAIL(order.id)}>
              Chi tiết giao dịch
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      </div>

      <ConfirmActionDialog
        open={confirmRotateOpen}
        onOpenChange={setConfirmRotateOpen}
        tone="destructive"
        title="Đổi liên kết mời & Hủy lượt giữ chỗ hiện tại"
        description="Người mua hiện tại đang giữ chỗ giao dịch này. Nếu cấp liên kết mời mới, lượt giữ chỗ hiện tại sẽ bị hủy và liên kết cũ không còn hiệu lực."
        confirmLabel="Xác nhận đổi liên kết"
        busy={rotating}
        onConfirm={executeRotateInvite}
      />
    </div>
  );
}
