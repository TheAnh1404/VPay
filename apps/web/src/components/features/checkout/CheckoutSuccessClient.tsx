"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Clock,
  Download,
  ExternalLink,
  Gavel,
  Loader2,
  Lock,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/components/ui/toast";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { TechDetails } from "@/components/shared/TechDetails";
import { useSession } from "@/components/live/session";
import { errorMessage, isNotFoundError } from "@/lib/errors";
import { inspectionWindowLabel, phaseLabel, TERMS } from "@/lib/terminology";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
  isFinalEscrowPhase,
} from "@/components/features/transactions/transaction-helpers";
import {
  formatAssetFromBaseUnits,
  formatDurationVi,
  formatUnixTimestampVi,
  formatVndInteger,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { walletForDeal } from "@/lib/wallet";
import { escrowService } from "@/services/escrow.service";
import { ApiFailure, stellarService } from "@/services/stellar.service";
import type { LiveOrder } from "@/types/vpay";
import {
  ESTIMATED_NETWORK_FEE_STROOPS,
  fundingState,
} from "./checkout-helpers";
import { BuyerProgressStepper } from "./BuyerProgressStepper";
import { cn } from "@/lib/utils";

const unconfirmedCopy = {
  pending: [
    "Đang chờ mạng lưới xác nhận thanh toán",
    "Hệ thống đang kiểm tra xác nhận giao dịch. Hãy bấm kiểm tra lại trước khi thử ký lại.",
  ],
  prepared: [
    "Đang chờ bạn xác nhận trên ví",
    "Mở ví Varial để hoàn thành yêu cầu ký hiện tại. Nếu đã đóng ví, hãy bấm kiểm tra lại trạng thái.",
  ],
  cancelled: [
    "Giao dịch đã hủy",
    "Giao dịch này đã kết thúc trước khi ký quỹ.",
  ],
  failed: [
    "Thanh toán ký quỹ chưa thành công",
    "Quay lại màn hình thanh toán để kiểm tra nguyên nhân và thử lại khi đơn còn giữ chỗ.",
  ],
  expired: [
    "Phiên giữ chỗ hoặc thanh toán đã hết hạn",
    "Mở lại lời mời nếu còn hiệu lực hoặc liên hệ người bán để nhận lời mời mới.",
  ],
  unfunded: [
    "Đơn hàng chưa được ký quỹ",
    "Khoản tiền sẽ được ghi nhận ngay sau khi giao dịch ký quỹ hoàn tất.",
  ],
} as const;

interface CheckoutSuccessClientProps {
  txId: string;
}

export function CheckoutSuccessClient({ txId }: CheckoutSuccessClientProps) {
  const session = useSession();
  const { pushToast } = useToast();
  const signedIn = Boolean(session.user);

  const [deal, setDeal] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [reconciling, setReconciling] = useState(false);
  const [reconcileError, setReconcileError] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusCode, setStatusCode] = useState<number | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [receiptDownloaded, setReceiptDownloaded] = useState(false);

  const loadDeal = useCallback(async () => {
    if (!signedIn) return;
    setLoading(true);
    setErrorMsg(null);
    setStatusCode(null);
    setNotFound(false);
    try {
      const data = await escrowService.getDeal(txId);
      setDeal(data);
    } catch (err) {
      setDeal(null);
      if (err instanceof ApiFailure) setStatusCode(err.status);
      setNotFound(isNotFoundError(err));
      setErrorMsg(
        errorMessage(err, "Không tải được thông tin biên nhận giao dịch.")
      );
    } finally {
      setLoading(false);
    }
  }, [signedIn, txId]);

  useEffect(() => {
    if (signedIn) {
      void loadDeal();
    } else if (session.user === null) {
      setLoading(false);
    }
  }, [signedIn, session.user, loadDeal]);

  const handleReconcile = async () => {
    if (!deal) return;
    setReconciling(true);
    setReconcileError("");
    try {
      const updated = await escrowService.reconcileDeal(
        deal.id,
        walletForDeal(session.user, deal)
      );
      setDeal(updated);
    } catch (err) {
      setReconcileError(
        errorMessage(err, "Chưa thể kiểm tra xác nhận giao dịch.")
      );
    } finally {
      setReconciling(false);
    }
  };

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

  if (errorMsg || !deal) {
    return (
      <StateDisplay
        variant={statusCode === 403 ? "403" : notFound ? "404" : "error"}
        title={
          notFound
            ? `Không tìm thấy biên nhận giao dịch #${truncateMiddle(txId, 8, 6)}`
            : "Không thể tải biên nhận giao dịch"
        }
        description={errorMsg ?? undefined}
        onAction={() => void loadDeal()}
        secondaryActionLabel="Về danh sách giao dịch"
        secondaryActionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
      />
    );
  }

  const state = fundingState(deal);
  if (state !== "confirmed") {
    const [title, description] = unconfirmedCopy[state];
    const canReconcile = state === "pending" || state === "prepared";
    const canCheckout =
      walletForDeal(session.user, deal) === deal.buyer &&
      deal.phase === "Reserved" &&
      deal.reserved_until > Date.now() / 1000;
    return (
      <Card className="mx-auto max-w-2xl rounded-xl">
        <CardHeader className="space-y-2">
          <StatusBadge status={deal.phase} />
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-vpay-muted">{description}</p>
          {reconcileError && (
            <p role="alert" className="text-sm text-vpay-danger">
              {reconcileError}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {canReconcile && (
              <Button
                onClick={handleReconcile}
                disabled={reconciling}
                className="min-h-10"
              >
                {reconciling ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                Kiểm tra lại trạng thái
              </Button>
            )}
            {canCheckout && (
              <Button variant="accent" asChild className="min-h-10">
                <Link href={VPAY_ROUTES.CHECKOUT(deal.id)}>
                  Tiếp tục thanh toán ký quỹ
                </Link>
              </Button>
            )}
            <Button variant="outline" asChild className="min-h-10">
              <Link href={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}>
                Xem chi tiết giao dịch
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const contractId = deal.contract || stellarService.getContractAddress();
  const assetCode = getDealAsset(deal);
  const principalMinor = getDealPrincipalMinor(deal);
  const vndInfo = getDealVndInfo(deal);
  const settled = isFinalEscrowPhase(deal.phase);
  const primaryLedger = deal.ledgerReceipts.find(
    (receipt) => receipt.phase === "Funded"
  );
  const primaryIntent = deal.receipts.find(
    (receipt) => receipt.action === "fund" && receipt.status === "Confirmed"
  );
  const primaryHash = primaryLedger?.hash || primaryIntent?.hash || "";

  const shipCompleted = [
    "Shipped",
    "Inspecting",
    "Disputed",
    "ReturnRequired",
    "ReturnInspect",
    "ReturnDisputed",
    "Released",
    "Refunded",
    "Split",
  ].includes(deal.phase);
  const inspectCompleted = [
    "Disputed",
    "ReturnRequired",
    "ReturnInspect",
    "ReturnDisputed",
    "Released",
    "Refunded",
    "Split",
  ].includes(deal.phase);

  const nextSteps = [
    {
      id: "locked",
      title: `Đã khóa ${formatAssetFromBaseUnits(principalMinor, assetCode, { showUnit: true })} an toàn`,
      description:
        "Tiền được giữ độc lập trong hợp đồng ký quỹ — người bán không thể tự ý rút trước khi hoàn tất giao nhận.",
      status: "done" as const,
      icon: Lock,
    },
    {
      id: "ship",
      title: "Người bán bàn giao & gửi hàng",
      description: `Người bán có ${formatDurationVi(deal.terms.ship_window)} để gửi hàng và cập nhật mã vận đơn.`,
      status: shipCompleted
        ? ("done" as const)
        : deal.phase === "Funded"
          ? ("current" as const)
          : ("pending" as const),
      icon: Truck,
    },
    {
      id: "inspect",
      title: `Nhận hàng & ${inspectionWindowLabel(deal.terms.inspection)}`,
      description: `Sau khi giao hàng thành công, bạn có ${formatDurationVi(deal.terms.inspection)} để kiểm tra kỹ hàng hóa.`,
      status: inspectCompleted
        ? ("done" as const)
        : deal.phase === "Inspecting"
          ? ("current" as const)
          : ("pending" as const),
      icon: PackageCheck,
    },
    {
      id: "resolve",
      title: `${TERMS.RELEASE} hoặc mở ${TERMS.DISPUTE.toLowerCase()}`,
      description: `Nếu hài lòng, bạn xác nhận ${TERMS.RELEASE.toLowerCase()} cho người bán. Nếu hàng không đúng cam kết, mở ${TERMS.DISPUTE.toLowerCase()} để được bảo vệ.`,
      status: settled
        ? ("done" as const)
        : deal.phase === "Disputed" || deal.phase === "ReturnDisputed"
          ? ("current" as const)
          : ("pending" as const),
      icon: Gavel,
    },
  ];

  const handleDownloadReceipt = () => {
    const contentLines = [
      `VPAY — BIÊN NHẬN KÝ QUỸ ${assetCode}`,
      "===========================================",
      `Mã giao dịch: #${deal.id}`,
      `Sản phẩm: ${deal.terms.title}`,
      `Số lượng: ${deal.terms.quantity}`,
      `Trạng thái hiện tại: ${phaseLabel(deal.phase)}`,
      `Người mua: ${deal.buyer ?? "—"}`,
      `Người bán: ${deal.seller}`,
      `Tài sản ký quỹ: ${assetCode}`,
      `Giá trị ký quỹ: ${formatAssetFromBaseUnits(principalMinor, assetCode, { showUnit: true })}`,
      ...(vndInfo.vndAmount
        ? [
            `Giá trị quy đổi VND (${vndInfo.mode === "locked" ? "đã khóa tỷ giá" : "tham khảo"}): ${formatVndInteger(vndInfo.vndAmount)}`,
          ]
        : []),
      `Phí nền tảng VPay: 0 ${assetCode} (0%)`,
      `Phí mạng Stellar ước tính: ~${formatAssetFromBaseUnits(ESTIMATED_NETWORK_FEE_STROOPS, "XLM", { showUnit: true })} / lệnh`,
      `Thời hạn ${TERMS.INSPECTION.toLowerCase()}: ${formatDurationVi(deal.terms.inspection)}`,
      `Thời hạn gửi hàng: ${formatDurationVi(deal.terms.ship_window)}`,
      `Mã hợp đồng ký quỹ: ${contractId || "—"}`,
      `Mã giao dịch Stellar: ${primaryHash || "Đang đồng bộ mã sổ cái"}`,
    ];
    const content = "\uFEFF" + contentLines.join("\n");

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `bien-nhan-ky-quy-${deal.id}.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    setReceiptDownloaded(true);
    pushToast({
      tone: "emerald",
      title: "Đã tải biên nhận giao dịch",
      description: `bien-nhan-ky-quy-${deal.id}.txt`,
    });
    window.setTimeout(() => setReceiptDownloaded(false), 3000);
  };

  return (
    <div className="space-y-8">
      <BuyerProgressStepper currentStepIndex={3} />

      {/* Celebratory Receipt Header */}
      <section className="mx-auto flex max-w-2xl flex-col items-center rounded-xl border border-vpay-emerald/25 bg-gradient-to-b from-vpay-emerald/10 via-surface-lowest to-surface-lowest px-5 py-8 text-center shadow-card">
        <div className="relative mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-vpay-emerald/15">
          <div className="relative z-10 flex h-14 w-14 items-center justify-center rounded-full bg-vpay-emerald text-white shadow-elevated">
            <Check className="h-8 w-8 stroke-[2.5]" aria-hidden="true" />
          </div>
        </div>

        <Badge variant="emerald" className="mb-3 px-3 py-1">
          Thanh toán ký quỹ đã hoàn tất
        </Badge>

        <h2 className="text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
          {settled
            ? phaseLabel(deal.phase)
            : `Đã khóa ${formatAssetFromBaseUnits(principalMinor, assetCode, { showUnit: true })} an toàn`}
        </h2>

        <p className="mt-2.5 break-words text-sm leading-relaxed text-vpay-muted">
          {TERMS.DEAL}{" "}
          <span
            title={`#${deal.id}`}
            className="font-mono-tabular font-semibold text-vpay-ink"
          >
            #{truncateMiddle(deal.id, 8, 6)}
          </span>{" "}
          đã được bảo vệ thành công. Người bán có thể tiến hành giao hàng cho
          bạn.
        </p>

        <div className="mt-4 rounded-xl border border-border bg-surface-low px-5 py-3">
          <EscrowAmount
            amount={principalMinor}
            asset={assetCode}
            vndAmount={vndInfo.vndAmount}
            vndLabelMode={vndInfo.mode}
            size="lg"
            className="items-center"
          />
        </div>
      </section>

      {deal.phase === "Funded" && (
        <Alert variant="emerald" className="rounded-xl p-5">
          <Lock className="h-5 w-5" />
          <AlertTitle className="flex flex-wrap items-center gap-2 text-base">
            <span>Khoản {assetCode} đang được giữ độc lập để bảo vệ bạn</span>
            <StatusBadge status={deal.phase} />
          </AlertTitle>
          <AlertDescription className="mt-1 text-sm leading-relaxed">
            Người bán chỉ nhận {TERMS.RELEASE.toLowerCase()} sau khi hàng được
            giao thành công và hết thời hạn{" "}
            <strong>{inspectionWindowLabel(deal.terms.inspection)}</strong>. Nếu
            hàng hóa không đúng cam kết, bạn luôn có quyền mở{" "}
            {TERMS.DISPUTE.toLowerCase()} để giữ tiền.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-6 lg:col-span-7">
          {/* What happens next timeline */}
          <Card className="rounded-xl">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">
                Điều gì sẽ diễn ra tiếp theo?
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-5">
              <ol className="space-y-4">
                {nextSteps.map((step, index) => {
                  const Icon = step.icon;
                  const isLast = index === nextSteps.length - 1;
                  return (
                    <li key={step.id} className="relative flex gap-3.5">
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "absolute left-4 top-9 bottom-[-1rem] w-px",
                            step.status === "done"
                              ? "bg-vpay-emerald/40"
                              : "bg-border"
                          )}
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className={cn(
                          "relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold",
                          step.status === "done"
                            ? "border-vpay-emerald bg-vpay-emerald text-white"
                            : step.status === "current"
                              ? "border-primary bg-primary text-vpay-lime"
                              : "border-border bg-surface-low text-vpay-muted"
                        )}
                      >
                        {step.status === "done" ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <Icon className="h-4 w-4" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1 pb-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold text-vpay-ink">
                            {step.title}
                          </h3>
                          {step.status === "current" && (
                            <Badge variant="accent" className="text-[10px]">
                              Bước tiếp theo
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs leading-relaxed text-vpay-muted">
                          {step.description}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>

          {/* Receipt Summary Card */}
          <Card className="rounded-xl">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <CardTitle className="text-base">
                Biên nhận chi tiết giao dịch
              </CardTitle>
              <StatusBadge status={deal.phase} />
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <div className="flex items-start gap-4 rounded-xl bg-surface-low p-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-primary text-vpay-lime">
                  <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-bold text-vpay-ink">
                    {deal.terms.title}
                  </h3>
                  {deal.terms.description && (
                    <p className="mt-1 text-xs leading-relaxed text-vpay-muted">
                      {deal.terms.description}
                    </p>
                  )}
                  <p className="mt-1.5 text-xs font-medium text-vpay-emerald">
                    Số lượng: {deal.terms.quantity} • Hạn gửi hàng:{" "}
                    {formatDurationVi(deal.terms.ship_window)} •{" "}
                    {inspectionWindowLabel(deal.terms.inspection)}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-vpay-muted">
                    Số {assetCode} đang khóa bảo vệ
                  </span>
                  <EscrowAmount
                    amount={
                      deal.financial.lockedMinor ?? deal.financial.lockedStroops
                    }
                    asset={assetCode}
                    vndAmount={vndInfo.vndAmount}
                    vndLabelMode={vndInfo.mode}
                    size="sm"
                    className="items-end"
                  />
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-vpay-muted">Phí nền tảng VPay</span>
                  <span className="font-mono-tabular font-semibold text-vpay-emerald">
                    0 {assetCode} (0%)
                  </span>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-vpay-muted">
                    Phí mạng Stellar ước tính
                  </span>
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

                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-vpay-muted">Ví người mua</span>
                  <code className="font-mono-tabular font-semibold text-vpay-ink">
                    {deal.buyer ? truncateMiddle(deal.buyer, 8, 6) : "—"}
                  </code>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-vpay-muted">Ví người bán</span>
                  <code className="font-mono-tabular font-semibold text-vpay-ink">
                    {truncateMiddle(deal.seller, 8, 6)}
                  </code>
                </div>

                {deal.deadline > 0 && (
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="text-vpay-muted">Mốc hạn hiện tại</span>
                    <span className="inline-flex items-center gap-1 font-mono-tabular font-semibold text-vpay-ink">
                      <Clock
                        className="h-3.5 w-3.5 text-vpay-emerald"
                        aria-hidden="true"
                      />
                      {formatUnixTimestampVi(deal.deadline)}
                    </span>
                  </div>
                )}
              </div>

              {/* Stellar Ledger / Contract proofs neatly collapsed in TechDetails */}
              <TechDetails summary="Chi tiết kỹ thuật & bằng chứng sổ cái Stellar">
                {contractId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-lowest p-3">
                    <span className="font-medium text-vpay-muted">
                      Hợp đồng Soroban:
                    </span>
                    <a
                      href={stellarService.getExplorerContractUrl(contractId)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-9 items-center gap-1 font-mono-tabular font-semibold text-vpay-emerald hover:underline"
                    >
                      {truncateMiddle(contractId, 8, 6)}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                )}

                {deal.ledgerReceipts.length > 0 ? (
                  deal.ledgerReceipts.map((lr) => (
                    <div
                      key={`${lr.revision}-${lr.hash}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-lowest p-3"
                    >
                      <div>
                        <p className="font-semibold text-vpay-ink">
                          Rev {lr.revision} • {phaseLabel(lr.phase)}
                        </p>
                        <p className="text-[11px] text-vpay-muted">
                          Ledger #{lr.ledger} • {formatUnixTimestampVi(lr.at)}
                        </p>
                      </div>
                      <StellarTxBadge hash={lr.hash} label="Stellar Tx" />
                    </div>
                  ))
                ) : deal.receipts.length > 0 ? (
                  deal.receipts.map((r) => (
                    <div
                      key={`${r.action}-${r.created}-${r.hash}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-lowest p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-tabular font-semibold text-vpay-ink">
                          {r.action}
                        </span>
                        <StatusBadge status={r.status} />
                      </div>
                      <StellarTxBadge hash={r.hash} label="Tx Hash" />
                    </div>
                  ))
                ) : (
                  <p className="text-vpay-muted">
                    Chưa có mã giao dịch sổ cái được ghi nhận.
                  </p>
                )}
              </TechDetails>
            </CardContent>
          </Card>
        </div>

        {/* Sticky Actions Column */}
        <div className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:col-span-5">
          <Card className="rounded-xl shadow-elevated">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">Thao tác tiếp theo</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              <Button
                variant="accent"
                size="lg"
                className="h-auto min-h-11 w-full whitespace-normal py-2.5 text-center leading-snug"
                asChild
              >
                <Link
                  href={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}
                  title={`Theo dõi giao dịch #${deal.id}`}
                >
                  <span>
                    Theo dõi giao dịch #{truncateMiddle(deal.id, 6, 4)}
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
              </Button>

              <Button
                variant="outline"
                className="h-auto min-h-10 w-full whitespace-normal py-2 text-center leading-snug"
                asChild
              >
                <Link href={VPAY_ROUTES.APP_FINANCE_RECEIPT(deal.id)}>
                  <span>Xem lịch sử thanh toán &amp; đối soát</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
              </Button>

              <Button
                type="button"
                variant="secondary"
                className="h-auto min-h-10 w-full whitespace-normal py-2 text-center leading-snug"
                onClick={handleDownloadReceipt}
              >
                <Download className="h-4 w-4 shrink-0" />
                <span>
                  {receiptDownloaded
                    ? "Đã tải biên nhận (.txt)"
                    : "Tải biên nhận có dấu tiếng Việt (.txt)"}
                </span>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
