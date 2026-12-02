"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileSearch,
  Gavel,
  Send,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { XlmAmount } from "@/components/shared/XlmAmount";
import {
  getErrorMessage,
  hasDeclinedCurrentRevision,
  isFreshAuthError,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import {
  formatAssetFromBaseUnits,
  formatBaseUnitsInput,
  parseAssetToBaseUnits,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { useWalletAccount } from "@/components/live/session";

interface ArbitrationPrepareViewProps {
  caseId: string;
}

export function ArbitrationPrepareView({ caseId }: ArbitrationPrepareViewProps) {
  const session = useWalletAccount();
  const { user } = session;
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    caseId,
    15000
  );

  const [buyerXlmInput, setBuyerXlmInput] = useState("0");
  const [draftRationale, setDraftRationale] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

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

  const previewSplit = useMemo(() => {
    if (!order) return null;
    const total = BigInt(principalMinor);
    try {
      const buyerStroops = BigInt(
        parseAssetToBaseUnits(buyerXlmInput || "0", assetCode)
      );
      if (buyerStroops < 0n || buyerStroops > total) {
        return { valid: false as const, message: "Khoản chia vượt quá tổng ký quỹ." };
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
        message: getErrorMessage(err, `Số ${assetCode} không hợp lệ.`),
      };
    }
  }, [order, buyerXlmInput, assetCode, principalMinor]);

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

  const declined = hasDeclinedCurrentRevision(order, user.address);
  const isAssigned = order.assigned === user.address;
  const canDraft =
    isAssigned &&
    !declined &&
    ["Disputed", "ReturnDisputed", "ReturnRequired", "ReturnInspect"].includes(
      order.phase
    );

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess(false);
    setNeedsReauth(false);

    if (!draftRationale.trim()) {
      setSaveError("Vui lòng nhập nội dung dự thảo kết luận.");
      return;
    }

    const summaryLine = previewSplit?.valid
      ? `${draftRationale.trim()}\n[Dự kiến phân bổ: Người mua ${formatAssetFromBaseUnits(previewSplit.buyerStroops, assetCode, { showUnit: true })} / Người bán ${formatAssetFromBaseUnits(previewSplit.sellerStroops, assetCode, { showUnit: true })}]`
      : draftRationale.trim();

    setSaving(true);
    try {
      await escrowService.postNote(order.id, {
        kind: "DraftDecision",
        content: summaryLine,
      });
      setSaveSuccess(true);
      await refresh();
    } catch (err) {
      if (isFreshAuthError(err)) setNeedsReauth(true);
      setSaveError(getErrorMessage(err, "Không thể lưu dự thảo."));
    } finally {
      setSaving(false);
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
        </div>

        {isAssigned && !declined && ["Disputed", "ReturnDisputed"].includes(order.phase) && (
          <Button variant="accent" size="sm" asChild>
            <Link href={VPAY_ROUTES.ARBITRATION_EXECUTE(order.id)}>
              <Gavel className="h-4 w-4" />
              Sang bước Ký quyết định
            </Link>
          </Button>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Split Simulator */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileSearch className="h-4 w-4 text-vpay-emerald" />
              Mô phỏng phân bổ {assetCode} trước khi ký
            </CardTitle>
            <CardDescription>
              Tổng quỹ ký quỹ:{" "}
              <strong>
                {formatAssetFromBaseUnits(
                  principalMinor,
                  assetCode,
                  { showUnit: true }
                )}
              </strong>{" "}
              (đơn vị chuẩn 7 chữ số thập phân)
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setBuyerXlmInput("0")}
              >
                0% Người mua (Release Seller)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const half = BigInt(principalMinor) / 2n;
                  setBuyerXlmInput(formatBaseUnitsInput(half));
                }}
              >
                Chia 50 / 50
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setBuyerXlmInput(formatBaseUnitsInput(principalMinor))
                }
              >
                100% Người mua (Refund)
              </Button>
            </div>

            <div className="space-y-2">
              <Label htmlFor="prep-buyer-xlm">
                Khoản hoàn Người mua ({assetCode})
              </Label>
              <Input
                id="prep-buyer-xlm"
                value={buyerXlmInput}
                onChange={(e) => setBuyerXlmInput(e.target.value)}
                placeholder="0"
              />
            </div>

            {previewSplit && !previewSplit.valid ? (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>{previewSplit.message}</AlertTitle>
              </Alert>
            ) : (
              previewSplit && (
                <div className="grid gap-3 rounded-xl border border-border bg-surface-low/60 p-4 sm:grid-cols-2">
                  <div>
                    <div className="text-xs text-vpay-muted">Người mua nhận</div>
                    <XlmAmount
                      amount={previewSplit.buyerStroops}
                      asset={assetCode}
                      size="md"
                    />
                  </div>
                  <div>
                    <div className="text-xs text-vpay-muted">Người bán nhận</div>
                    <XlmAmount
                      amount={previewSplit.sellerStroops}
                      asset={assetCode}
                      size="md"
                    />
                  </div>
                </div>
              )
            )}
          </CardContent>
        </Card>

        {/* DraftDecision Form */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Lưu dự thảo kết luận (DraftDecision)
            </CardTitle>
            <CardDescription>
              Ghi nhận phương án dự kiến vào nhật ký nội bộ (<code className="font-mono-tabular">scope=staff</code>)
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!canDraft ? (
              <Alert>
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Không thể lập dự thảo</AlertTitle>
                <AlertDescription>
                  Hồ sơ chưa được gán cho bạn, đã từ chối phân công hoặc đã kết thúc.
                </AlertDescription>
              </Alert>
            ) : (
              <form onSubmit={handleSaveDraft} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="draft-rationale">Căn cứ & Nhận định dự thảo</Label>
                  <Textarea
                    id="draft-rationale"
                    rows={5}
                    value={draftRationale}
                    onChange={(e) => setDraftRationale(e.target.value)}
                    placeholder="Tóm tắt đối chiếu chứng cứ SHA-256 và lập luận phán quyết..."
                    required
                  />
                </div>

                {saveError && (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>Lỗi lưu dự thảo</AlertTitle>
                    <AlertDescription className="space-y-2">
                      <p>{saveError}</p>
                      {needsReauth && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void session.connect().then(() => setNeedsReauth(false))}
                        >
                          <WalletCards className="h-4 w-4" />
                          Xác thực lại ví Varial
                        </Button>
                      )}
                    </AlertDescription>
                  </Alert>
                )}

                {saveSuccess && (
                  <Alert variant="emerald">
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertTitle>Đã lưu DraftDecision vào hồ sơ</AlertTitle>
                  </Alert>
                )}

                <Button type="submit" variant="accent" disabled={saving}>
                  <Send className="h-4 w-4" />
                  {saving ? "Đang lưu..." : "Lưu dự thảo kết luận"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
