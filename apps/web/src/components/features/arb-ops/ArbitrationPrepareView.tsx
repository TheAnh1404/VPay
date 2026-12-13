"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileSearch,
  Gavel,
  Send,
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
import { useToast } from "@/components/ui/toast";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { PayoutSplitSummary } from "@/components/shared/PayoutSplitSummary";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  ArbBreadcrumbs,
  CopyableId,
  FreshAuthPrompt,
  InlineReauthButton,
  clearFreshAuthRecord,
} from "@/components/features/arb-ops/ArbSharedControls";
import {
  extractLatestDraftDecision,
  formatDraftDecisionContent,
} from "@/components/features/arb-ops/arb-ops-data";
import {
  hasDeclinedCurrentRevision,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import { useWalletAccount } from "@/components/live/session";
import { errorMessage, isFreshAuthError, isNotFoundError } from "@/lib/errors";
import {
  formatAssetFromBaseUnits,
  formatBaseUnitsInput,
  parseAssetToBaseUnits,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";

interface ArbitrationPrepareViewProps {
  caseId: string;
}

export function ArbitrationPrepareView({ caseId }: ArbitrationPrepareViewProps) {
  const { pushToast } = useToast();
  const session = useWalletAccount();
  const { user } = session;
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    caseId,
    15000
  );

  const [buyerAmountInput, setBuyerAmountInput] = useState("0");
  const [needsReturn, setNeedsReturn] = useState(false);
  const [draftRationale, setDraftRationale] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const prefilledKeyRef = useRef<string | null>(null);

  const assetCode = getDealAsset(order);
  const principalMinor = getDealPrincipalMinor(order);
  const vndInfo = getDealVndInfo(order);
  const lockedVndTotal =
    vndInfo.mode === "locked" ? vndInfo.vndAmount : null;
  const fxRateNum =
    order?.activeQuote?.fxRateNum ??
    order?.indicativeFx?.fxRateNum ??
    order?.indicativeFx?.vndPerUsdc ??
    null;
  const fxRateDen =
    order?.activeQuote?.fxRateDen ?? order?.indicativeFx?.fxRateDen ?? "1";

  const latestDraft = useMemo(() => {
    if (!order) return null;
    return extractLatestDraftDecision(order, assetCode, principalMinor);
  }, [order, assetCode, principalMinor]);

  useEffect(() => {
    if (!order) return;
    const key = `${order.id}:${order.revision}`;
    if (prefilledKeyRef.current === key) return;
    prefilledKeyRef.current = key;

    if (latestDraft) {
      if (latestDraft.customBuyerInput !== null) {
        setBuyerAmountInput(latestDraft.customBuyerInput);
      }
      setNeedsReturn(order.phase === "Disputed" && latestDraft.needsReturn);
      if (latestDraft.rationale) {
        setDraftRationale(latestDraft.rationale);
      }
    }
  }, [order, latestDraft]);

  const previewSplit = useMemo(() => {
    if (!order) return null;
    const total = BigInt(principalMinor);
    try {
      const trimmed = buyerAmountInput.trim();
      if (!trimmed) {
        return {
          valid: false as const,
          message: `Nhập số ${assetCode} dự kiến hoàn cho Người mua.`,
        };
      }
      const buyerBaseUnits = BigInt(parseAssetToBaseUnits(trimmed, assetCode));
      if (buyerBaseUnits < 0n || buyerBaseUnits > total) {
        return {
          valid: false as const,
          message: "Khoản chia không được âm hoặc vượt quá tổng ký quỹ.",
        };
      }
      const sellerBaseUnits = total - buyerBaseUnits;
      return {
        valid: true as const,
        buyerBaseUnits: buyerBaseUnits.toString(),
        sellerBaseUnits: sellerBaseUnits.toString(),
      };
    } catch (err) {
      return {
        valid: false as const,
        message: errorMessage(err, `Số ${assetCode} không hợp lệ.`),
      };
    }
  }, [order, buyerAmountInput, assetCode, principalMinor]);

  if (loading) return <StateDisplay variant="loading" />;

  if (error || !order) {
    const notFound = errorStatus === 404 || isNotFoundError(error);
    return (
      <StateDisplay
        variant={
          errorStatus === 403
            ? "forbidden"
            : notFound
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
  const canReturn = order.phase === "Disputed";
  const canDraft =
    isAssigned &&
    !declined &&
    ["Disputed", "ReturnDisputed", "ReturnRequired", "ReturnInspect"].includes(
      order.phase
    );

  const applyRatio = (percent: number) => {
    const total = BigInt(principalMinor);
    const buyer = (total * BigInt(percent)) / 100n;
    setBuyerAmountInput(formatBaseUnitsInput(buyer));
    if (percent === 0) setNeedsReturn(false);
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess(false);
    setNeedsReauth(false);

    if (!previewSplit?.valid) {
      setSaveError(previewSplit?.message ?? `Số ${assetCode} không hợp lệ.`);
      return;
    }

    if (!draftRationale.trim()) {
      setSaveError("Vui lòng nhập nội dung dự thảo kết luận.");
      return;
    }

    const effectiveNeedsReturn =
      canReturn && needsReturn && BigInt(previewSplit.buyerBaseUnits) > 0n;

    const summaryLine = formatDraftDecisionContent({
      rationale: draftRationale,
      buyerBaseUnits: previewSplit.buyerBaseUnits,
      sellerBaseUnits: previewSplit.sellerBaseUnits,
      assetCode,
      needsReturn: effectiveNeedsReturn,
    });

    setSaving(true);
    try {
      await escrowService.postNote(order.id, {
        kind: "DraftDecision",
        content: summaryLine,
      });
      setSaveSuccess(true);
      pushToast({
        tone: "emerald",
        title: "Đã lưu dự thảo phán quyết",
        description: "Phương án phân bổ và lập luận sẽ tự động điền sẵn ở bước ký.",
      });
      await refresh();
    } catch (err) {
      if (isFreshAuthError(err)) {
        clearFreshAuthRecord(user.address);
        setNeedsReauth(true);
      }
      setSaveError(errorMessage(err, "Không thể lưu dự thảo."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <ArbBreadcrumbs
        items={[
          { label: TERMS.ARBITRATION_PORTAL, href: VPAY_ROUTES.ARBITRATION_DASHBOARD },
          { label: "Hồ sơ", href: VPAY_ROUTES.ARBITRATION_CASES },
          {
            label: truncateMiddle(order.id, 6, 4),
            href: VPAY_ROUTES.ARBITRATION_CASE(order.id),
          },
          { label: "Chuẩn bị & Dự thảo" },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-lowest p-4 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild className="min-h-9">
            <Link href={VPAY_ROUTES.ARBITRATION_CASE(order.id)}>
              <ArrowLeft className="h-4 w-4" />
              Về hồ sơ
            </Link>
          </Button>
          <CopyableId value={order.id} label="mã giao dịch" />
          <StatusBadge status={order.phase} />
          <Badge variant="secondary" className="font-mono-tabular">
            Phiên bản #{order.revision}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <EscrowAmount
            amount={principalMinor}
            asset={assetCode}
            vndAmount={lockedVndTotal}
            indicativeFxRate={lockedVndTotal ? undefined : fxRateNum}
            indicativeFxDen={fxRateDen}
            vndLabelMode={vndInfo.mode}
            size="sm"
          />
          {isAssigned &&
            !declined &&
            ["Disputed", "ReturnDisputed"].includes(order.phase) && (
              <Button variant="accent" size="sm" asChild className="min-h-9">
                <Link href={VPAY_ROUTES.ARBITRATION_EXECUTE(order.id)}>
                  <Gavel className="h-4 w-4" />
                  Sang bước Ký quyết định
                </Link>
              </Button>
            )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Split Simulator */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileSearch className="h-4 w-4 text-vpay-emerald" />
              Mô phỏng {TERMS.SPLIT.toLowerCase()} ({assetCode})
            </CardTitle>
            <CardDescription>
              Tổng quỹ ký quỹ:{" "}
              <strong>
                {formatAssetFromBaseUnits(principalMinor, assetCode, {
                  showUnit: true,
                })}
              </strong>
              . Chọn nhanh tỷ lệ hoặc nhập chính xác khoản hoàn cho Người mua để xem
              quy đổi VND hai phía.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {[
                { pct: 0, label: "0% (Giải ngân Người bán)" },
                { pct: 25, label: "25% Người mua" },
                { pct: 50, label: "Chia 50 / 50" },
                { pct: 75, label: "75% Người mua" },
                { pct: 100, label: "100% (Hoàn Người mua)" },
              ].map((preset) => (
                <Button
                  key={preset.pct}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => applyRatio(preset.pct)}
                  className="min-h-9"
                >
                  {preset.label}
                </Button>
              ))}
            </div>

            <div className="space-y-2">
              <Label htmlFor="prep-buyer-amount">
                Khoản hoàn Người mua ({assetCode})
              </Label>
              <Input
                id="prep-buyer-amount"
                inputMode="decimal"
                value={buyerAmountInput}
                onChange={(e) => setBuyerAmountInput(e.target.value)}
                placeholder="0"
              />
            </div>

            {canReturn && (
              <div className="flex items-start gap-2.5 rounded-lg border border-border bg-surface-low/60 p-3">
                <Checkbox
                  id="prep-needs-return"
                  checked={needsReturn}
                  onCheckedChange={(v) => setNeedsReturn(Boolean(v))}
                />
                <Label
                  htmlFor="prep-needs-return"
                  className="cursor-pointer text-xs leading-relaxed text-vpay-ink"
                >
                  Dự kiến yêu cầu Người mua hoàn trả hàng trước khi hoàn tiền.
                </Label>
              </div>
            )}

            {previewSplit && !previewSplit.valid ? (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>{previewSplit.message}</AlertTitle>
              </Alert>
            ) : (
              previewSplit && (
                <PayoutSplitSummary
                  asset={assetCode}
                  totalBaseUnits={principalMinor}
                  buyerBaseUnits={previewSplit.buyerBaseUnits}
                  vndTotal={lockedVndTotal}
                  fxRateNum={fxRateNum}
                  fxRateDen={fxRateDen}
                  needsReturn={
                    canReturn &&
                    needsReturn &&
                    BigInt(previewSplit.buyerBaseUnits) > 0n
                  }
                />
              )
            )}
          </CardContent>
        </Card>

        {/* DraftDecision Form */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Lưu dự thảo kết luận nội bộ
            </CardTitle>
            <CardDescription>
              Lưu phương án dự kiến và lập luận vào hồ sơ nội bộ; dữ liệu này sẽ được
              điền sẵn khi bạn chuyển sang bước Ký phán quyết.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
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
                <FreshAuthPrompt
                  address={user.address}
                  connect={session.connect}
                  reactiveRequired={needsReauth}
                  onReauthenticated={() => setNeedsReauth(false)}
                  title="Xác thực ví trước khi lưu dự thảo"
                />

                <div className="space-y-2">
                  <Label htmlFor="draft-rationale">
                    Căn cứ & Nhận định dự thảo
                  </Label>
                  <Textarea
                    id="draft-rationale"
                    rows={5}
                    value={draftRationale}
                    onChange={(e) => setDraftRationale(e.target.value)}
                    placeholder="Tóm tắt đối chiếu chứng cứ, điều khoản áp dụng và lập luận phân xử..."
                    required
                  />
                </div>

                {saveError && (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>Lỗi lưu dự thảo</AlertTitle>
                    <AlertDescription className="space-y-2 text-xs">
                      <p>{saveError}</p>
                      {needsReauth && (
                        <InlineReauthButton
                          address={user.address}
                          connect={session.connect}
                          onReauthenticated={() => setNeedsReauth(false)}
                        />
                      )}
                    </AlertDescription>
                  </Alert>
                )}

                {saveSuccess && (
                  <Alert variant="emerald">
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertTitle>Đã lưu dự thảo vào hồ sơ</AlertTitle>
                    <AlertDescription className="mt-1 text-xs">
                      Bạn có thể chuyển sang bước Ký quyết định để kiểm tra lại và
                      ký thực thi trên chuỗi.
                    </AlertDescription>
                  </Alert>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    type="submit"
                    variant="accent"
                    disabled={saving || !previewSplit?.valid}
                    className="min-h-10"
                  >
                    <Send className="h-4 w-4" />
                    {saving ? "Đang lưu..." : "Lưu dự thảo kết luận"}
                  </Button>

                  {["Disputed", "ReturnDisputed"].includes(order.phase) && (
                    <Button
                      variant="outline"
                      size="sm"
                      asChild
                      className="min-h-10"
                    >
                      <Link href={VPAY_ROUTES.ARBITRATION_EXECUTE(order.id)}>
                        <Gavel className="h-4 w-4" />
                        Sang bước Ký quyết định
                      </Link>
                    </Button>
                  )}
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
