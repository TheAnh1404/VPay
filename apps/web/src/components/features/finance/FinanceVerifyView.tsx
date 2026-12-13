"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  ExternalLink,
  Lock,
  RefreshCw,
  Sparkles,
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
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/components/ui/toast";
import { useOptionalAccount } from "@/components/live/session";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getLiveLabel,
} from "@/components/features/transactions/transaction-helpers";
import { errorMessage, isNotFoundError } from "@/lib/errors";
import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { walletForDeal } from "@/lib/wallet";
import { escrowService } from "@/services/escrow.service";
import { stellarService } from "@/services/stellar.service";
import type { LiveOrder } from "@/types/vpay";

interface FinanceVerifyViewProps {
  financeId: string;
}

export function FinanceVerifyView({ financeId }: FinanceVerifyViewProps) {
  const user = useOptionalAccount()?.user;
  const { pushToast } = useToast();
  const [order, setOrder] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifiedAt, setVerifiedAt] = useState("");
  const [verifyError, setVerifyError] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadDeal = useCallback(async () => {
    setError(null);
    try {
      const data = await escrowService.getDeal(financeId);
      setOrder(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [financeId]);

  useEffect(() => {
    setLoading(true);
    void loadDeal();
  }, [loadDeal]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      pushToast({
        title: "Đã sao chép vào bộ nhớ tạm",
        tone: "emerald",
        durationMs: 2000,
      });
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleReconcile = async () => {
    if (!order) return;
    setVerifying(true);
    setVerifyError("");
    try {
      const reconciled = await escrowService.reconcileDeal(
        order.id,
        walletForDeal(user, order)
      );
      setOrder(reconciled);
      const timeLabel = `Đã đối soát Stellar lúc ${new Date().toLocaleTimeString("vi-VN")}`;
      setVerifiedAt(timeLabel);
      pushToast({
        title: "Đối soát thành công",
        description: timeLabel,
        tone: "emerald",
      });
    } catch (err) {
      const msg = errorMessage(err, "Không thể đối soát lại với mạng Stellar.");
      setVerifyError(msg);
      pushToast({
        title: "Đối soát thất bại",
        description: msg,
        tone: "destructive",
      });
    } finally {
      setVerifying(false);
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
          title={`Không tìm thấy chứng từ xác minh #${financeId}`}
          description={
            error
              ? errorMessage(error, "Không có bản ghi Stellar tương ứng.")
              : "Không có bản ghi Stellar tương ứng."
          }
          actionLabel="Quay lại Ví & Biên nhận"
          actionHref={VPAY_ROUTES.APP_FINANCE}
        />
      );
    }
    return (
      <StateDisplay
        variant="error"
        title="Không thể tải dữ liệu xác minh"
        description={errorMessage(error, "Đã xảy ra lỗi khi tải chứng từ xác minh.")}
        onAction={() => {
          setLoading(true);
          void loadDeal();
        }}
        secondaryActionLabel="Quay lại Ví & Biên nhận"
        secondaryActionHref={VPAY_ROUTES.APP_FINANCE}
      />
    );
  }

  const contractId = order.contract || stellarService.getContractAddress();
  const latestLedger = order.ledgerReceipts[order.ledgerReceipts.length - 1];
  const latestTxHash =
    latestLedger?.hash || order.receipts[order.receipts.length - 1]?.hash || "";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-vpay-muted">
          <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
            Tổng quan
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link href={VPAY_ROUTES.APP_FINANCE} className="hover:text-vpay-ink">
            Ví &amp; Biên nhận
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link
            href={VPAY_ROUTES.APP_FINANCE_DETAIL(order.id)}
            className="font-mono-tabular hover:text-vpay-ink"
          >
            #{truncateMiddle(order.id, 7, 5)}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-semibold text-vpay-ink">Xác minh sổ cái</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="min-h-9" asChild>
            <Link href={VPAY_ROUTES.APP_FINANCE_DETAIL(order.id)}>
              <ArrowLeft className="h-4 w-4" />
              Về chi tiết tài chính
            </Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9"
            disabled={verifying}
            onClick={() => void handleReconcile()}
          >
            <RefreshCw
              className={`h-4 w-4 ${verifying ? "animate-spin" : ""}`}
            />
            {verifying ? "Đang đối soát..." : "Đối soát lại Stellar"}
          </Button>
          {latestTxHash && (
            <Button variant="accent" size="sm" className="min-h-9" asChild>
              <a
                href={stellarService.getExplorerTxUrl(latestTxHash, "TESTNET")}
                target="_blank"
                rel="noopener noreferrer"
              >
                Mở Stellar Expert
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          )}
        </div>
      </div>

      {verifyError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle className="text-xs font-semibold">Đối soát thất bại</AlertTitle>
          <AlertDescription className="text-xs">{verifyError}</AlertDescription>
        </Alert>
      )}

      <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
        <Lock className="h-4 w-4 text-vpay-emerald" />
        <AlertTitle className="text-vpay-emerald-deep">
          Bảo mật tuyệt đối dữ liệu cá nhân (Zero-PII On-Chain)
        </AlertTitle>
        <AlertDescription className="text-xs text-vpay-muted">
          Hợp đồng thông minh Soroban trên Stellar Testnet chỉ lưu trữ thông số
          ký quỹ công khai (Contract ID, Terms Hash, số đơn vị tài sản 10⁻⁷, Ledger, Tx
          Hash). Mô tả sản phẩm và tệp chứng cứ không đưa lên sổ cái công khai.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader className="border-b border-border pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={order.phase} />
                <Badge variant="outline" className="font-mono-tabular">
                  #{truncateMiddle(order.id, 8, 5)}
                </Badge>
              </div>
              <CardTitle className="mt-2 text-lg">
                Xác thực Hợp đồng Soroban trên Stellar Testnet
              </CardTitle>
              <CardDescription>
                {verifiedAt ||
                  `Kiểm tra gần nhất: ${formatUnixTimestampVi(order.checked || order.created)}`}
              </CardDescription>
            </div>

            <div className="rounded-xl border border-vpay-emerald/25 bg-vpay-emerald/5 px-4 py-2.5 text-right">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-emerald-deep">
                Revision / Ledger
              </div>
              <div className="font-mono-tabular text-xl font-bold text-vpay-ink">
                v{order.revision}
                {latestLedger ? ` • #${latestLedger.ledger}` : ""}
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-border bg-surface-low/60 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Soroban Contract ID
                </span>
                {contractId && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleCopy("contract", contractId)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-vpay-muted hover:bg-surface-container hover:text-vpay-ink"
                      aria-label="Sao chép Contract ID"
                    >
                      {copiedKey === "contract" ? (
                        <Check className="h-4 w-4 text-vpay-emerald" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </button>
                    <a
                      href={stellarService.getExplorerContractUrl(
                        contractId,
                        "TESTNET"
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Xem hợp đồng trên Stellar Explorer"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-vpay-muted hover:bg-surface-container hover:text-vpay-emerald"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </div>
                )}
              </div>
              <code className="mt-2 block break-all font-mono-tabular text-xs font-semibold text-vpay-ink">
                {contractId || "Chưa khởi tạo contract trên chain"}
              </code>
            </div>

            <div className="rounded-xl border border-border bg-surface-low/60 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Terms Hash (v{order.version})
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy("hash", order.hash)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-vpay-muted hover:bg-surface-container hover:text-vpay-ink"
                  aria-label="Sao chép mã băm điều khoản"
                >
                  {copiedKey === "hash" ? (
                    <Check className="h-4 w-4 text-vpay-emerald" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              </div>
              <code className="mt-2 block break-all font-mono-tabular text-xs font-semibold text-vpay-ink">
                {order.hash}
              </code>
            </div>
          </div>

          <div className="grid gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-lg border border-border p-3">
              <div className="text-vpay-muted">Mạng xác thực</div>
              <div className="mt-1 font-mono-tabular font-bold text-vpay-ink">
                Stellar Testnet (Soroban RPC)
              </div>
            </div>
            <div className="rounded-lg border border-border p-3">
              <div className="text-vpay-muted">Giá trị hợp đồng</div>
              <div className="mt-1 font-mono-tabular font-bold text-vpay-ink">
                {formatAssetFromBaseUnits(
                  getDealPrincipalMinor(order),
                  getDealAsset(order),
                  { showUnit: true }
                )}
              </div>
            </div>
            <div className="rounded-lg border border-border p-3">
              <div className="text-vpay-muted">Trạng thái thanh toán</div>
              <div className="mt-1 font-bold text-vpay-ink">
                {getLiveLabel(order.financial.payment)}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-vpay-emerald" />
            Sự kiện sổ cái đã đối soát ({order.ledgerReceipts.length})
          </CardTitle>
          <CardDescription>
            Dữ liệu đồng bộ trực tiếp từ sự kiện contract Soroban
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {order.ledgerReceipts.length === 0 ? (
            <p className="text-xs text-vpay-muted">
              Chưa có sự kiện on-chain nào được ghi nhận cho giao dịch này.
            </p>
          ) : (
            order.ledgerReceipts.map((lr) => (
              <div
                key={`${lr.revision}-${lr.hash}`}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface-lowest p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="emerald" className="text-[11px]">
                      <CheckCircle2 className="h-3 w-3" />
                      Ledger #{lr.ledger}
                    </Badge>
                    <span className="font-semibold text-vpay-ink">
                      {getLiveLabel(lr.phase)} (v{lr.revision})
                    </span>
                  </div>
                  <div className="font-mono-tabular text-xs text-vpay-muted">
                    {formatUnixTimestampVi(lr.at)}
                  </div>
                </div>
                {lr.hash && <StellarTxBadge hash={lr.hash} label="Tx" />}
              </div>
            ))
          )}

          <Separator className="my-2" />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-vpay-muted">
            <span>
              Xem bản in biên nhận điện tử để lưu trữ hoặc đối chiếu nội bộ.
            </span>
            <Link
              href={VPAY_ROUTES.APP_FINANCE_RECEIPT(order.id)}
              className="font-semibold text-vpay-emerald hover:underline"
            >
              Mở biên nhận in ấn →
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
