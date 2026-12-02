"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FolderLock,
  ShieldCheck,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import {
  getErrorMessage,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, getUnixCountdownParts } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";

interface InspectionViewProps {
  txId: string;
}

export function InspectionView({ txId }: InspectionViewProps) {
  const { user } = useAccount();
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    txId,
    12000
  );

  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [releasedHash, setReleasedHash] = useState<string | null>(null);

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
  const isBuyer = order.buyer === wallet;
  const countdown = getUnixCountdownParts(order.deadline);
  const canRelease = isBuyer && order.phase === "Inspecting";
  const canDispute =
    (isBuyer || order.seller === wallet) &&
    order.phase === "Inspecting" &&
    !countdown.expired;

  const handleRelease = async () => {
    if (!confirmed) return;
    setActionError(null);
    setBusy(true);
    try {
      if (!wallet) throw new Error("Không tìm thấy ví của giao dịch.");
      const res = await escrowService.invokeAction(order.id, wallet, {
        action: "release",
        confirm: true,
      });
      setReleasedHash(res.hash);
      await refresh();
    } catch (err) {
      setActionError(getErrorMessage(err, "Không thể ký lệnh release."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <StatusBadge status={order.phase} />
            <CardTitle className="text-lg">{order.terms.title}</CardTitle>
            <CardDescription className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Hạn hậu kiểm: {formatUnixTimestampVi(order.deadline)} (
              {countdown.expired ? "Đã hết hạn" : countdown.label})
            </CardDescription>
          </div>
          <EscrowAmount
            amount={getDealPrincipalMinor(order)}
            asset={getDealAsset(order)}
            vndAmount={getDealVndInfo(order).vndAmount}
            vndLabelMode={getDealVndInfo(order).mode}
            size="lg"
            showNetwork
          />
        </CardHeader>

        <CardContent className="space-y-4">
          {canRelease && (
            <div className="space-y-4 rounded-xl border border-border bg-surface-low/60 p-4">
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id="inspect-confirm-release"
                  checked={confirmed}
                  onCheckedChange={(v) => setConfirmed(Boolean(v))}
                />
                <Label
                  htmlFor="inspect-confirm-release"
                  className="text-xs leading-relaxed text-vpay-ink"
                >
                  Tôi xác nhận hàng hóa đúng cam kết và đồng ý ký lệnh{" "}
                  <code className="font-mono-tabular">release</code> giải ngân{" "}
                  {getDealAsset(order)} cho Người bán trên Stellar Soroban.
                </Label>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="accent"
                  disabled={busy || !confirmed}
                  onClick={handleRelease}
                >
                  <ShieldCheck className="h-4 w-4" />
                  {busy ? "Đang ký Varial..." : "Xác nhận hàng & Giải ngân"}
                </Button>
                {canDispute && (
                  <Button variant="destructive" asChild>
                    <Link href={VPAY_ROUTES.APP_DISPUTE_NEW(order.id)}>
                      <AlertTriangle className="h-4 w-4" />
                      Mở khiếu nại
                    </Link>
                  </Button>
                )}
              </div>
            </div>
          )}

          {releasedHash && (
            <Alert variant="emerald">
              <CheckCircle2 className="h-4 w-4" />
              <AlertTitle>Đã gửi lệnh giải ngân ({releasedHash})</AlertTitle>
            </Alert>
          )}

          {actionError && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Không thể thực hiện</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href={VPAY_ROUTES.APP_TX_DETAIL(order.id)}>
                Xem chi tiết giao dịch
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href={VPAY_ROUTES.APP_DISPUTE_EVIDENCE(order.id)}>
                <FolderLock className="h-4 w-4" />
                Chứng cứ ({order.evidence.length})
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
