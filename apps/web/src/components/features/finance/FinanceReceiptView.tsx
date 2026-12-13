"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Download,
  Lock,
  Printer,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { buildTextReceiptContent } from "@/components/features/finance/finance-helpers";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
  getLiveLabel,
} from "@/components/features/transactions/transaction-helpers";
import { errorMessage, isNotFoundError } from "@/lib/errors";
import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  formatVndInteger,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { stellarService } from "@/services/stellar.service";
import type { LiveOrder } from "@/types/vpay";

interface FinanceReceiptViewProps {
  financeId: string;
}

export function FinanceReceiptView({ financeId }: FinanceReceiptViewProps) {
  const [order, setOrder] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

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

  const handleDownloadText = () => {
    if (!order) return;
    const content = buildTextReceiptContent(order);
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vpay-receipt-${order.id}.txt`;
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
          title={`Không tìm thấy biên nhận #${financeId}`}
          description={
            error
              ? errorMessage(error, "Biên nhận không tồn tại.")
              : "Biên nhận không tồn tại."
          }
          actionLabel="Quay lại Ví & Biên nhận"
          actionHref={VPAY_ROUTES.APP_FINANCE}
        />
      );
    }
    return (
      <StateDisplay
        variant="error"
        title="Không thể tải biên nhận giao dịch"
        description={errorMessage(error, "Đã xảy ra lỗi khi tải biên nhận.")}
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
  const assetCode = getDealAsset(order);
  const principalMinor = getDealPrincipalMinor(order);
  const vndInfo = getDealVndInfo(order);
  const lockedMinor =
    order.financial.lockedMinor || order.financial.lockedStroops;
  const paidSellerMinor =
    order.financial.paidSellerMinor || order.financial.paidSellerStroops;
  const paidBuyerMinor =
    order.financial.paidBuyerMinor || order.financial.paidBuyerStroops;
  const settled = ["Released", "Refunded", "Split"].includes(order.phase);
  const awaitingPayoutCheck = settled && order.financial.payoutCheckedLedger == null;

  return (
    <div className="space-y-5">
      <style jsx global>{`
        @media print {
          header,
          aside,
          nav,
          .no-print {
            display: none !important;
          }
          body {
            background: #ffffff !important;
          }
          main {
            max-width: 100% !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .print-sheet {
            box-shadow: none !important;
            border: 1px solid #d5dae6 !important;
          }
        }
      `}</style>

      <div className="no-print flex flex-wrap items-center justify-between gap-3">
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
          <span className="font-semibold text-vpay-ink">Biên nhận</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="min-h-9" asChild>
            <Link href={VPAY_ROUTES.APP_FINANCE_DETAIL(order.id)}>
              <ArrowLeft className="h-4 w-4" />
              Về chi tiết tài chính
            </Link>
          </Button>
          <Button variant="outline" size="sm" className="min-h-9" onClick={handleDownloadText}>
            <Download className="h-4 w-4" />
            Tải bản lưu (.TXT)
          </Button>
          <Button
            variant="default"
            size="sm"
            className="min-h-9"
            onClick={() => window.print()}
          >
            <Printer className="h-4 w-4 text-vpay-lime" />
            In biên nhận (A4)
          </Button>
        </div>
      </div>

      <Card className="print-sheet mx-auto max-w-3xl overflow-hidden bg-white shadow-elevated">
        <div className="border-b border-border bg-vpay-charcoal px-6 py-6 text-white sm:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-vpay-lime text-vpay-lime-ink">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <div>
                <div className="text-lg font-bold tracking-tight">
                  VPAY ESCROW
                </div>
                <div className="text-xs text-white/75">
                  Ký quỹ {assetCode} • Stellar Testnet (Soroban)
                </div>
              </div>
            </div>

            <div className="sm:text-right">
              <Badge className="border-vpay-emerald/40 bg-vpay-emerald/20 text-vpay-emerald-soft">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Chứng từ ký quỹ
              </Badge>
              <div className="mt-1.5 font-mono-tabular text-sm font-bold">
                #{truncateMiddle(order.id, 8, 6)}
              </div>
              <div className="text-xs text-white/70">
                Tạo lúc: {formatUnixTimestampVi(order.created)}
              </div>
            </div>
          </div>
        </div>

        <CardContent className="space-y-6 p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-xl font-bold uppercase tracking-tight text-vpay-ink">
                Biên nhận giao dịch ký quỹ {assetCode}
              </h2>
              <p className="mt-0.5 text-xs text-vpay-muted">
                {order.terms.title}
              </p>
            </div>
            <StatusBadge status={order.phase} />
          </div>

          <div className="grid gap-4 rounded-xl border border-border bg-surface-low/50 p-4 sm:grid-cols-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                Ví Người bán (Seller)
              </div>
              <div className="mt-1 break-all font-mono-tabular text-xs font-bold text-vpay-ink">
                {order.seller}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                Ví Người mua (Buyer)
              </div>
              <div className="mt-1 break-all font-mono-tabular text-xs font-bold text-vpay-ink">
                {order.buyer ?? "Chưa tham gia"}
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-surface-low text-xs uppercase text-vpay-muted">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Khoản mục</th>
                  <th className="px-4 py-3 text-right font-semibold">
                    Giá trị ({assetCode})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <tr>
                  <td className="px-4 py-3 font-semibold text-vpay-ink">
                    Giá trị hợp đồng (v{order.version})
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular font-semibold text-vpay-ink">
                    {formatAssetFromBaseUnits(principalMinor, assetCode, {
                      showUnit: true,
                    })}
                  </td>
                </tr>
                {vndInfo.vndAmount && (
                  <tr>
                    <td className="px-4 py-3 text-vpay-muted">
                      Giá trị VND {vndInfo.mode === "locked" ? "(đã khóa tỷ giá)" : "(tham khảo)"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-tabular font-semibold text-vpay-ink">
                      {formatVndInteger(vndInfo.vndAmount)}
                    </td>
                  </tr>
                )}
                <tr>
                  <td className="px-4 py-3 font-semibold text-vpay-ink">
                    Phí nền tảng VPay
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular font-semibold text-vpay-emerald">
                    0 {assetCode} (Gas mạng trả bằng XLM)
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 text-vpay-muted">
                    Đang khóa trong Escrow
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-vpay-ink">
                    {formatAssetFromBaseUnits(lockedMinor, assetCode, {
                      showUnit: true,
                    })}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 text-vpay-muted">
                    Đã giải ngân cho Người bán
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-vpay-ink">
                    {awaitingPayoutCheck ? "Đang đối soát" : formatAssetFromBaseUnits(paidSellerMinor, assetCode, {
                      showUnit: true,
                    })}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 text-vpay-muted">
                    Đã hoàn trả cho Người mua
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-vpay-ink">
                    {awaitingPayoutCheck ? "Đang đối soát" : formatAssetFromBaseUnits(paidBuyerMinor, assetCode, {
                      showUnit: true,
                    })}
                  </td>
                </tr>
                {settled && !awaitingPayoutCheck && (
                  <>
                    <tr>
                      <td className="px-4 py-3 text-vpay-muted">Người bán còn chờ nhận</td>
                      <td className="px-4 py-3 text-right font-mono-tabular">
                        {formatAssetFromBaseUnits(order.financial.sellerUnclaimedMinor ?? "0", assetCode, { showUnit: true })}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 text-vpay-muted">Người mua còn chờ nhận</td>
                      <td className="px-4 py-3 text-right font-mono-tabular">
                        {formatAssetFromBaseUnits(order.financial.buyerUnclaimedMinor ?? "0", assetCode, { showUnit: true })}
                      </td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>

          <div className="grid gap-3 text-xs sm:grid-cols-2">
            <div className="rounded-lg border border-border p-3">
              <div className="text-vpay-muted">Soroban Contract ID</div>
              <div className="mt-1 break-all font-mono-tabular font-bold text-vpay-ink">
                {contractId || "Chưa triển khai"}
              </div>
            </div>
            <div className="rounded-lg border border-border p-3">
              <div className="text-vpay-muted">Hash điều khoản (v{order.version})</div>
              <div className="mt-1 break-all font-mono-tabular font-bold text-vpay-ink">
                {order.hash}
              </div>
            </div>
          </div>

          {order.ledgerReceipts.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Dấu vết sổ cái Stellar Testnet
              </div>
              {order.ledgerReceipts.map((lr) => (
                <div
                  key={`${lr.revision}-${lr.hash}`}
                  className="rounded-lg border border-border bg-surface-low/50 p-3 font-mono-tabular text-[11px]"
                >
                  <div className="font-semibold text-vpay-ink">
                    [v{lr.revision}] {getLiveLabel(lr.phase)} • Ledger #
                    {lr.ledger} • {formatUnixTimestampVi(lr.at)}
                  </div>
                  <div className="mt-1 break-all text-vpay-muted">
                    Tx: {lr.hash}
                  </div>
                </div>
              ))}
            </div>
          )}

          <Separator />

          <div className="flex items-start gap-2 rounded-xl border border-border bg-surface-low p-4 text-xs text-vpay-muted">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
            <span>
              Biên nhận phản ánh trạng thái đối soát giữa máy chủ VPay và hợp
              đồng Soroban trên Stellar Testnet.
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
