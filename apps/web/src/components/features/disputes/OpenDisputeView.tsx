"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  HelpCircle,
  Lock,
  PackageX,
  Scale,
  ShieldAlert,
  Truck,
  Wrench,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TechDetails } from "@/components/shared/TechDetails";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import {
  checkDisputeEligibility,
  getErrorMessage,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";

interface OpenDisputeViewProps {
  txId: string;
}

const MAX_DISPUTE_TEXT_LENGTH = 4000;

const REASON_PRESETS = [
  {
    code: "NOT_AS_DESCRIBED",
    title: "Sai lệch cam kết kỹ thuật",
    description:
      "Sản phẩm không đúng mô tả, thông số hoặc tình trạng đã chốt trong điều khoản.",
    icon: AlertTriangle,
  },
  {
    code: "DAMAGED_IN_TRANSIT",
    title: "Hư hỏng / Trầy xước khi nhận",
    description:
      "Hàng hóa hoặc kiện hàng hoàn bị cấn móp, hư hỏng ngoại quan.",
    icon: ShieldAlert,
  },
  {
    code: "MISSING_ACCESSORIES",
    title: "Thiếu phụ kiện / Số lượng",
    description:
      "Thiếu phụ kiện đi kèm hoặc không đủ số lượng đã thỏa thuận.",
    icon: PackageX,
  },
  {
    code: "COUNTERFEIT",
    title: "Nghi ngờ linh kiện / Hàng giả",
    description:
      "Sản phẩm có dấu hiệu sửa chữa, thay linh kiện hoặc không chính hãng.",
    icon: Wrench,
  },
  {
    code: "LOGISTICS_ISSUE",
    title: "Sự cố giao nhận / Quá hạn",
    description:
      "Kiện hàng thất lạc, rách niêm phong hoặc quá hạn nghĩa vụ giao/hoàn hàng.",
    icon: Truck,
  },
  {
    code: "OTHER",
    title: "Vấn đề phát sinh khác",
    description:
      "Các lý do khác cần tạm khóa giải ngân để Trọng tài viên phân xử.",
    icon: HelpCircle,
  },
] as const;

export function OpenDisputeView({ txId }: OpenDisputeViewProps) {
  const router = useRouter();
  const { pushToast } = useToast();
  const { user } = useAccount();
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(txId, 0);

  const [selectedPreset, setSelectedPreset] = useState<string>(
    REASON_PRESETS[0].title
  );
  const [reasonDetail, setReasonDetail] = useState("");
  const [requestText, setRequestText] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  if (loading) return <StateDisplay variant="loading" />;

  if (error || !order) {
    return (
      <StateDisplay
        variant={
          errorStatus === 403
            ? "forbidden"
            : errorStatus === 404
              ? "not_found"
              : "error"
        }
        description={error ?? undefined}
        onAction={() => void refresh()}
      />
    );
  }

  const wallet = walletForDeal(user, order);
  const eligibility = checkDisputeEligibility(order, wallet ?? "");
  const dealAsset = getDealAsset(order);
  const vndInfo = getDealVndInfo(order);
  const maxReasonDetailLength = Math.max(
    100,
    MAX_DISPUTE_TEXT_LENGTH - selectedPreset.length - 2
  );
  const combinedReasonPreview = reasonDetail.trim()
    ? `${selectedPreset}: ${reasonDetail.trim()}`
    : selectedPreset;

  const handleValidateAndOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const combinedReason = combinedReasonPreview;
    const trimmedRequest = requestText.trim();

    if (combinedReason.length < 5) {
      setSubmitError(`Vui lòng nhập rõ lý do mở ${TERMS.DISPUTE.toLowerCase()}.`);
      return;
    }
    if (combinedReason.length > MAX_DISPUTE_TEXT_LENGTH) {
      setSubmitError(
        `Mô tả lý do không được vượt quá ${MAX_DISPUTE_TEXT_LENGTH.toLocaleString("vi-VN")} ký tự.`
      );
      return;
    }
    if (!trimmedRequest) {
      setSubmitError("Vui lòng nhập yêu cầu xử lý mong muốn.");
      return;
    }
    if (trimmedRequest.length > MAX_DISPUTE_TEXT_LENGTH) {
      setSubmitError(
        `Yêu cầu xử lý không được vượt quá ${MAX_DISPUTE_TEXT_LENGTH.toLocaleString("vi-VN")} ký tự.`
      );
      return;
    }

    setConfirmOpen(true);
  };

  const handleConfirmDispute = async () => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      if (!wallet) throw new Error("Không tìm thấy ví của giao dịch.");
      await escrowService.invokeAction(txId, wallet, {
        action: "dispute",
        reason: combinedReasonPreview.slice(0, MAX_DISPUTE_TEXT_LENGTH),
        request: requestText.trim().slice(0, MAX_DISPUTE_TEXT_LENGTH),
      });
      setConfirmOpen(false);
      pushToast({
        tone: "emerald",
        title: `Đã mở ${TERMS.DISPUTE}`,
        description: `Khoản ký quỹ đã được khóa an toàn để ${TERMS.ARBITRATOR} xem xét.`,
      });
      router.push(VPAY_ROUTES.APP_DISPUTE_DETAIL(txId));
    } catch (err) {
      setSubmitError(
        getErrorMessage(err, `Không thể ký lệnh mở ${TERMS.DISPUTE.toLowerCase()}.`)
      );
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav
          aria-label="Đường dẫn điều hướng"
          className="flex flex-wrap items-center gap-1.5 text-xs text-vpay-muted"
        >
          <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
            Tổng quan
          </Link>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          <Link
            href={VPAY_ROUTES.APP_TX_DETAIL(txId)}
            className="font-mono-tabular hover:text-vpay-ink"
          >
            {truncateMiddle(txId, 6, 4)}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="font-medium text-vpay-ink">Mở {TERMS.DISPUTE}</span>
        </nav>

        <Button variant="outline" size="sm" className="min-h-9" asChild>
          <Link href={VPAY_ROUTES.APP_TX_DETAIL(txId)}>
            <ArrowLeft className="h-4 w-4" />
            Quay lại {TERMS.DEAL.toLowerCase()}
          </Link>
        </Button>
      </div>

      {/* Deal Summary Card */}
      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="font-mono-tabular">
                {truncateMiddle(order.id, 6, 4)}
              </Badge>
              <StatusBadge status={order.phase} />
            </div>
            <CardTitle className="text-lg">{order.terms.title}</CardTitle>
            <CardDescription>
              Hạn hiện tại:{" "}
              {order.deadline ? formatUnixTimestampVi(order.deadline) : "—"}
            </CardDescription>
          </div>
          <EscrowAmount
            amount={getDealPrincipalMinor(order)}
            asset={dealAsset}
            vndAmount={vndInfo.vndAmount}
            vndLabelMode={vndInfo.mode}
            size="lg"
            showNetwork
          />
        </CardHeader>
      </Card>

      {!eligibility.eligible ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>
            Chưa đủ điều kiện mở {TERMS.DISPUTE.toLowerCase()} ở trạng thái này
          </AlertTitle>
          <AlertDescription className="mt-2 space-y-3">
            <p>{eligibility.reason}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" className="min-h-9" asChild>
                <Link href={VPAY_ROUTES.APP_TX_DETAIL(txId)}>
                  Về chi tiết {TERMS.DEAL.toLowerCase()}
                </Link>
              </Button>
              {["Disputed", "ReturnRequired", "ReturnInspect", "ReturnDisputed"].includes(
                order.phase
              ) && (
                <Button variant="accent" size="sm" className="min-h-9" asChild>
                  <Link href={VPAY_ROUTES.APP_DISPUTE_DETAIL(txId)}>
                    Mở hồ sơ {TERMS.DISPUTE.toLowerCase()} hiện tại
                  </Link>
                </Button>
              )}
            </div>
          </AlertDescription>
        </Alert>
      ) : (
        <form onSubmit={handleValidateAndOpenConfirm} className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Scale className="h-4 w-4 text-vpay-emerald" />
                1. Chọn nhóm lý do {TERMS.DISPUTE.toLowerCase()}
              </CardTitle>
              <CardDescription>
                Xác nhận bằng {TERMS.VARIAL_WALLET} để tạm khóa {TERMS.RELEASE.toLowerCase()} và
                chuyển hồ sơ sang quy trình phân xử.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div
                role="radiogroup"
                aria-label={`Nhóm lý do ${TERMS.DISPUTE.toLowerCase()}`}
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
              >
                {REASON_PRESETS.map((opt) => {
                  const Icon = opt.icon;
                  const active = selectedPreset === opt.title;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setSelectedPreset(opt.title)}
                      className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        active
                          ? "border-primary bg-surface-lowest shadow-card ring-1 ring-primary/20"
                          : "border-border bg-surface-low/40 hover:bg-surface-lowest"
                      }`}
                    >
                      <div
                        className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                          active
                            ? "bg-primary text-vpay-lime"
                            : "bg-surface-container text-vpay-muted"
                        }`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="text-sm font-semibold text-vpay-ink">
                        {opt.title}
                      </div>
                      <p className="text-xs leading-relaxed text-vpay-muted">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                2. Chi tiết sự cố &amp; Yêu cầu giải quyết
              </CardTitle>
              <CardDescription>
                Sau khi mở {TERMS.DISPUTE.toLowerCase()}, bạn có thể bổ sung ảnh, PDF hoặc
                video chứng cứ và đề xuất thỏa thuận trực tiếp.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="dispute-reason">Mô tả chi tiết lý do</Label>
                  <span className="font-mono-tabular text-[11px] text-vpay-muted">
                    {combinedReasonPreview.length.toLocaleString("vi-VN")} /{" "}
                    {MAX_DISPUTE_TEXT_LENGTH.toLocaleString("vi-VN")} ký tự
                  </span>
                </div>
                <Textarea
                  id="dispute-reason"
                  rows={4}
                  maxLength={maxReasonDetailLength}
                  value={reasonDetail}
                  onChange={(e) => setReasonDetail(e.target.value)}
                  placeholder="Mô tả rõ tình trạng sản phẩm, sai lệch so với cam kết hoặc sự cố giao nhận..."
                  required
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="dispute-request">Đề xuất / Yêu cầu xử lý</Label>
                  <span className="font-mono-tabular text-[11px] text-vpay-muted">
                    {requestText.length.toLocaleString("vi-VN")} /{" "}
                    {MAX_DISPUTE_TEXT_LENGTH.toLocaleString("vi-VN")} ký tự
                  </span>
                </div>
                <Textarea
                  id="dispute-request"
                  rows={3}
                  maxLength={MAX_DISPUTE_TEXT_LENGTH}
                  value={requestText}
                  onChange={(e) => setRequestText(e.target.value)}
                  placeholder={`Ví dụ: ${TERMS.REFUND} 100% ${dealAsset} sau khi trả hàng, hoặc khấu trừ một phần chi phí khắc phục...`}
                  required
                />
              </div>

              {submitError && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>Không thể gửi {TERMS.DISPUTE.toLowerCase()}</AlertTitle>
                  <AlertDescription>{submitError}</AlertDescription>
                </Alert>
              )}

              <div className="flex flex-col justify-between gap-3 rounded-lg border border-vpay-emerald/25 bg-vpay-emerald/5 p-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5 text-xs text-vpay-muted">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
                  <span>
                    Hệ thống sẽ yêu cầu bạn ký xác nhận trên{" "}
                    <strong className="text-vpay-ink">{TERMS.VARIAL_WALLET}</strong>. Quỹ{" "}
                    {dealAsset} vẫn được giữ an toàn trong hợp đồng ký quỹ cho tới khi có
                    phán quyết hoặc thỏa thuận giữa hai bên.
                  </span>
                </div>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={submitting}
                  className="shrink-0"
                >
                  Tiếp tục: Khóa giải ngân &amp; Mở {TERMS.DISPUTE.toLowerCase()}
                </Button>
              </div>

              <TechDetails summary="Chi tiết kỹ thuật khi mở khiếu nại">
                <p>
                  Thao tác này gửi lệnh <code className="font-mono-tabular">dispute</code> tới
                  hợp đồng ký quỹ Soroban trên Stellar Testnet để chuyển trạng thái giao dịch
                  sang <code className="font-mono-tabular">Disputed</code> và tạm dừng tự động
                  giải ngân.
                </p>
              </TechDetails>
            </CardContent>
          </Card>
        </form>
      )}

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open && !submitting) setConfirmOpen(false);
        }}
        title={`Xác nhận khóa giải ngân & mở ${TERMS.DISPUTE}`}
        description={`Bạn sắp khóa khoản tiền ký quỹ để chuyển hồ sơ cho ${TERMS.ARBITRATOR} phân xử. Sau khi xác nhận, chỉ khi có phán quyết hoặc thỏa thuận hợp lệ quỹ mới được phân bổ.`}
        tone="financial"
        confirmLabel={`Ký ${TERMS.VARIAL_WALLET} & Mở ${TERMS.DISPUTE}`}
        busy={submitting}
        onConfirm={handleConfirmDispute}
      >
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
            <span className="text-vpay-muted">Giá trị ký quỹ sẽ được khóa:</span>
            <EscrowAmount
              amount={getDealPrincipalMinor(order)}
              asset={dealAsset}
              vndAmount={vndInfo.vndAmount}
              vndLabelMode={vndInfo.mode}
              size="md"
            />
          </div>
          <div>
            <div className="font-semibold text-vpay-muted">Lý do:</div>
            <p className="mt-0.5 whitespace-pre-wrap text-vpay-ink">
              {combinedReasonPreview}
            </p>
          </div>
          <div>
            <div className="font-semibold text-vpay-muted">Yêu cầu xử lý:</div>
            <p className="mt-0.5 whitespace-pre-wrap text-vpay-ink">
              {requestText.trim()}
            </p>
          </div>
        </div>
      </ConfirmActionDialog>
    </div>
  );
}
