"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Gavel,
  ShieldCheck,
  WalletCards,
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
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { XlmAmount } from "@/components/shared/XlmAmount";
import {
  getErrorMessage,
  hasDeclinedCurrentRevision,
  isFreshAuthError,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import {
  formatAssetFromBaseUnits,
  parseAssetToBaseUnits,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { useWalletAccount } from "@/components/live/session";

interface ArbitrationExecuteViewProps {
  caseId: string;
}

type VerdictMode = "RELEASE_SELLER" | "REFUND_BUYER" | "SPLIT";

export function ArbitrationExecuteView({ caseId }: ArbitrationExecuteViewProps) {
  const router = useRouter();
  const session = useWalletAccount();
  const { user } = session;
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    caseId,
    12000
  );

  const [mode, setMode] = useState<VerdictMode>("REFUND_BUYER");
  const [customBuyerXlm, setCustomBuyerXlm] = useState("0");
  const [needsReturn, setNeedsReturn] = useState(false);
  const [rationale, setRationale] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [submittedHash, setSubmittedHash] = useState<string | null>(null);

  const assetCode = (
    order?.escrowAsset ||
    order?.terms.escrowAsset ||
    order?.terms.asset ||
    "XLM"
  ).toUpperCase();
  const principalMinor =
    order?.fundedAmountMinor ||
    order?.amountMinor ||
    order?.terms.amount ||
    "0";

  const computedShares = useMemo(() => {
    if (!order) return null;
    const total = BigInt(principalMinor);
    try {
      let buyerStroops = 0n;
      if (mode === "RELEASE_SELLER") {
        buyerStroops = 0n;
      } else if (mode === "REFUND_BUYER") {
        buyerStroops = total;
      } else {
        buyerStroops = BigInt(
          parseAssetToBaseUnits(customBuyerXlm || "0", assetCode)
        );
      }
      if (buyerStroops < 0n || buyerStroops > total) {
        return {
          valid: false as const,
          error: "Khoản phân bổ cho Người mua không được âm hoặc vượt quá tổng ký quỹ.",
        };
      }
      const sellerStroops = total - buyerStroops;
      return {
        valid: true as const,
        buyerStroops: buyerStroops.toString(),
        sellerStroops: sellerStroops.toString(),
      };
    } catch (err) {
      return {
        valid: false as const,
        error: getErrorMessage(err, `Giá trị ${assetCode} không hợp lệ.`),
      };
    }
  }, [order, mode, customBuyerXlm, assetCode, principalMinor]);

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

  const isAssigned = order.assigned === user.address;
  const declined = hasDeclinedCurrentRevision(order, user.address);
  const inDecidePhase = ["Disputed", "ReturnDisputed"].includes(order.phase);
  const canReturn = order.phase === "Disputed";
  const canExecute = isAssigned && !declined && inDecidePhase;

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setNeedsReauth(false);

    if (!computedShares?.valid) {
      setSubmitError(computedShares?.error ?? "Số XLM không hợp lệ.");
      return;
    }

    const effectiveNeedsReturn = canReturn && needsReturn;
    if (effectiveNeedsReturn && BigInt(computedShares.buyerStroops) <= 0n) {
      setSubmitError(
        `Phán quyết yêu cầu trả hàng bắt buộc phải có khoản hoàn Người mua > 0 ${assetCode}.`
      );
      return;
    }

    if (!rationale.trim()) {
      setSubmitError("Vui lòng nhập căn cứ phán quyết.");
      return;
    }

    if (!confirmed) {
      setSubmitError("Vui lòng tích xác nhận ký lệnh quyết toán Soroban.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await escrowService.invokeAction(order.id, user.address, {
        action: "decide",
        revision: order.revision,
        rationale: rationale.trim(),
        buyerShare: computedShares.buyerStroops,
        needsReturn: effectiveNeedsReturn,
      });
      setSubmittedHash(res.hash);
      await refresh();
    } catch (err) {
      if (isFreshAuthError(err)) setNeedsReauth(true);
      setSubmitError(
        getErrorMessage(err, "Không thể ký thực thi phán quyết trên Soroban.")
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={VPAY_ROUTES.ARBITRATION_CASE(order.id)}>
              <ArrowLeft className="h-4 w-4" />
              Về hồ sơ
            </Link>
          </Button>
          <Badge variant="outline" className="font-mono-tabular">
            {truncateMiddle(order.id, 6, 4)}
          </Badge>
          <StatusBadge status={order.phase} />
          <Badge variant="secondary">Rev #{order.revision}</Badge>
        </div>

        <XlmAmount
          amount={principalMinor}
          asset={assetCode}
          vndAmount={order.quotedVnd ?? order.terms.amountVnd}
          vndLabelMode={order.pricingMode === "VND_QUOTED" ? "locked" : "indicative"}
          size="lg"
          showNetwork
        />
      </div>

      {!canExecute ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Không thể ký lệnh decide ở trạng thái hiện tại</AlertTitle>
          <AlertDescription className="mt-2 space-y-2">
            <p>
              {declined
                ? "Bạn đã từ chối phân công cho phiên bản escrow này."
                : !isAssigned
                  ? "Ví hiện tại không phải Trọng tài viên được phân công."
                  : `Giao dịch đang ở trạng thái ${order.phase}, không nằm trong Disputed hoặc ReturnDisputed.`}
            </p>
            <Button variant="outline" size="sm" asChild>
              <Link href={VPAY_ROUTES.ARBITRATION_CASE(order.id)}>
                Quay lại hồ sơ
              </Link>
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <form onSubmit={handleExecute} className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Gavel className="h-4 w-4 text-vpay-emerald" />
                1. Chọn phương án phân bổ {assetCode} on-chain
              </CardTitle>
              <CardDescription>
                Lệnh <code className="font-mono-tabular">decide</code> yêu cầu phiên
                đăng nhập mới (≤ 10 phút) và chữ ký Varial trực tiếp lên hợp đồng Soroban.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                {(
                  [
                    {
                      key: "REFUND_BUYER",
                      title: "Hoàn 100% Người mua",
                      desc: "buyerShare = toàn bộ ký quỹ",
                    },
                    {
                      key: "RELEASE_SELLER",
                      title: "Giải ngân 100% Người bán",
                      desc: `buyerShare = 0 ${assetCode}`,
                    },
                    {
                      key: "SPLIT",
                      title: "Chia tỷ lệ (Split)",
                      desc: `Nhập chính xác số ${assetCode} cho Người mua`,
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setMode(item.key);
                      if (item.key === "RELEASE_SELLER") setNeedsReturn(false);
                    }}
                    className={`rounded-xl border p-4 text-left transition-all ${
                      mode === item.key
                        ? "border-primary bg-surface-lowest shadow-card ring-1 ring-primary/20"
                        : "border-border bg-surface-low/50 hover:bg-surface-lowest"
                    }`}
                  >
                    <div className="text-sm font-semibold text-vpay-ink">
                      {item.title}
                    </div>
                    <div className="mt-1 text-xs text-vpay-muted">
                      {item.desc}
                    </div>
                  </button>
                ))}
              </div>

              {mode === "SPLIT" && (
                <div className="space-y-2">
                  <Label htmlFor="exec-buyer-xlm">
                    Số {assetCode} hoàn về Người mua (tổng{" "}
                    {formatAssetFromBaseUnits(principalMinor, assetCode, {
                      showUnit: true,
                    })}
                    )
                  </Label>
                  <Input
                    id="exec-buyer-xlm"
                    value={customBuyerXlm}
                    onChange={(e) => setCustomBuyerXlm(e.target.value)}
                    placeholder="0"
                    required
                  />
                </div>
              )}

              {computedShares?.valid ? (
                <div className="grid gap-3 rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/5 p-4 sm:grid-cols-2">
                  <div>
                    <div className="text-xs text-vpay-muted">Người mua nhận</div>
                    <XlmAmount
                      amount={computedShares.buyerStroops}
                      asset={assetCode}
                      size="lg"
                    />
                  </div>
                  <div>
                    <div className="text-xs text-vpay-muted">Người bán nhận</div>
                    <XlmAmount
                      amount={computedShares.sellerStroops}
                      asset={assetCode}
                      size="lg"
                    />
                  </div>
                </div>
              ) : (
                computedShares && (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>{computedShares.error}</AlertTitle>
                  </Alert>
                )
              )}

              {canReturn && (
                <div className="flex items-start gap-2.5 rounded-lg border border-border bg-surface-low/60 p-3">
                  <Checkbox
                    id="exec-needs-return"
                    checked={needsReturn}
                    onCheckedChange={(v) => setNeedsReturn(Boolean(v))}
                  />
                  <Label
                    htmlFor="exec-needs-return"
                    className="text-xs leading-relaxed text-vpay-ink"
                  >
                    Yêu cầu Người mua hoàn trả hàng trước khi quyết toán (
                    <code className="font-mono-tabular">needsReturn = true</code> →
                    chuyển pha <code className="font-mono-tabular">ReturnRequired</code>).
                  </Label>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                2. Căn cứ kết luận & Ký Soroban
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="exec-rationale">Căn cứ phán quyết</Label>
                <Textarea
                  id="exec-rationale"
                  rows={4}
                  value={rationale}
                  onChange={(e) => setRationale(e.target.value)}
                  placeholder="Ghi rõ lý do, chứng cứ SHA-256 đã thẩm định và cơ sở phân bổ XLM..."
                  required
                />
              </div>

              <div className="flex items-start gap-2.5 rounded-lg border border-border p-3">
                <Checkbox
                  id="exec-confirm"
                  checked={confirmed}
                  onCheckedChange={(v) => setConfirmed(Boolean(v))}
                />
                <Label
                  htmlFor="exec-confirm"
                  className="text-xs leading-relaxed text-vpay-ink"
                >
                  Tôi xác nhận thực thi lệnh{" "}
                  <code className="font-mono-tabular">decide</code> trên hợp đồng
                  Soroban (Revision #{order.revision}). Lệnh đã xác nhận trên Stellar
                  Testnet không thể hoàn tác.
                </Label>
              </div>

              {submitError && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>Ký phán quyết thất bại</AlertTitle>
                  <AlertDescription className="space-y-2">
                    <p>{submitError}</p>
                    {needsReauth && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void session.connect().then(() => setNeedsReauth(false))
                        }
                      >
                        <WalletCards className="h-4 w-4" />
                        Xác thực lại ví Varial (≤ 600s)
                      </Button>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {submittedHash && (
                <Alert variant="emerald">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertTitle>Đã gửi phán quyết lên Stellar Testnet</AlertTitle>
                  <AlertDescription className="mt-2 flex flex-wrap items-center gap-3">
                    <StellarTxBadge hash={submittedHash} label="Decide Tx" />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        router.push(VPAY_ROUTES.ARBITRATION_CASE(order.id))
                      }
                    >
                      Về chi tiết hồ sơ
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex justify-end gap-2">
                <Button
                  type="submit"
                  variant="accent"
                  disabled={submitting || !confirmed || !computedShares?.valid}
                >
                  <ShieldCheck className="h-4 w-4" />
                  {submitting ? "Đang chuẩn bị & ký Varial..." : "Ký phán quyết decide"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
      )}
    </div>
  );
}
