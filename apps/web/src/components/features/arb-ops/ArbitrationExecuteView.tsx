"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileSearch,
  Gavel,
  ShieldCheck,
  Users,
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
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { PayoutSplitSummary } from "@/components/shared/PayoutSplitSummary";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { TechDetails } from "@/components/shared/TechDetails";
import {
  ArbBreadcrumbs,
  CopyableId,
  FreshAuthPrompt,
  InlineReauthButton,
  clearFreshAuthRecord,
} from "@/components/features/arb-ops/ArbSharedControls";
import {
  extractLatestDraftDecision,
  extractPendingJuryVerdict,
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
import { useSettlementProposals } from "@/components/features/disputes/SettlementProposals";
import { useWalletAccount } from "@/components/live/session";
import { errorMessage, isFreshAuthError, isNotFoundError } from "@/lib/errors";
import {
  formatAssetFromBaseUnits,
  formatBaseUnitsInput,
  formatUnixTimestampVi,
  parseAssetToBaseUnits,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS, phaseLabel } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";

interface ArbitrationExecuteViewProps {
  caseId: string;
}

type VerdictMode = "RELEASE_SELLER" | "REFUND_BUYER" | "SPLIT";

interface PendingConfirmation {
  buyerShare: string;
  needsReturn: boolean;
  rationale: string;
  proposalId?: string;
  returnFeePayer?: "buyer" | "seller";
  sourceLabel: string;
}

export function ArbitrationExecuteView({ caseId }: ArbitrationExecuteViewProps) {
  const router = useRouter();
  const { pushToast } = useToast();
  const session = useWalletAccount();
  const { user } = session;
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    caseId,
    12000
  );

  const [mode, setMode] = useState<VerdictMode>("REFUND_BUYER");
  const [customBuyerAmount, setCustomBuyerAmount] = useState("0");
  const [needsReturn, setNeedsReturn] = useState(false);
  const [returnFeePayer, setReturnFeePayer] = useState<"" | "buyer" | "seller">("");
  const [rationale, setRationale] = useState("");
  const [proposalId, setProposalId] = useState<string | undefined>(undefined);
  const [prefilledFromDraftAt, setPrefilledFromDraftAt] = useState<number | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [submittedHash, setSubmittedHash] = useState<string | null>(null);

  const prefilledKeyRef = useRef<string | null>(null);

  const { result: agreements, error: proposalError } = useSettlementProposals({
    id: caseId,
    revision: order?.revision ?? -1,
  });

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
      if (latestDraft.mode) setMode(latestDraft.mode);
      if (latestDraft.customBuyerInput !== null) {
        setCustomBuyerAmount(latestDraft.customBuyerInput);
      }
      setNeedsReturn(order.phase === "Disputed" && latestDraft.needsReturn);
      if (latestDraft.rationale) setRationale(latestDraft.rationale);
      setProposalId(undefined);
      setPrefilledFromDraftAt(latestDraft.at);
    } else {
      setPrefilledFromDraftAt(null);
    }
  }, [order, latestDraft]);

  const computedShares = useMemo(() => {
    if (!order) return null;
    const total = BigInt(principalMinor);
    try {
      let buyerBaseUnits = 0n;
      if (mode === "RELEASE_SELLER") {
        buyerBaseUnits = 0n;
      } else if (mode === "REFUND_BUYER") {
        buyerBaseUnits = total;
      } else {
        const trimmed = customBuyerAmount.trim();
        if (!trimmed) {
          return {
            valid: false as const,
            error: `Vui lòng nhập số ${assetCode} hoàn cho Người mua.`,
          };
        }
        buyerBaseUnits = BigInt(parseAssetToBaseUnits(trimmed, assetCode));
      }
      if (buyerBaseUnits < 0n || buyerBaseUnits > total) {
        return {
          valid: false as const,
          error: "Khoản phân bổ cho Người mua không được âm hoặc vượt quá tổng ký quỹ.",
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
        error: errorMessage(err, `Giá trị ${assetCode} không hợp lệ.`),
      };
    }
  }, [order, mode, customBuyerAmount, assetCode, principalMinor]);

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

  const isAssigned = order.assigned === user.address;
  const declined = hasDeclinedCurrentRevision(order, user.address);
  const inDecidePhase = ["Disputed", "ReturnDisputed"].includes(order.phase);
  const canReturn = order.phase === "Disputed";
  const canExecute = isAssigned && !declined && inDecidePhase;
  const agreed = agreements?.enabled
    ? agreements.proposals.find(
        (proposal) =>
          proposal.revision === order.revision && proposal.state === "ACCEPTED"
      )
    : undefined;
  const pendingJuryVerdict = extractPendingJuryVerdict(order, principalMinor);

  function useAgreedProposal() {
    if (!agreed) return;
    setProposalId(agreed.id);
    setMode(
      agreed.buyer_share === "0"
        ? "RELEASE_SELLER"
        : agreed.buyer_share === principalMinor
          ? "REFUND_BUYER"
          : "SPLIT"
    );
    setCustomBuyerAmount(formatBaseUnitsInput(agreed.buyer_share));
    setNeedsReturn(canReturn && Boolean(agreed.needs_return));
    setReturnFeePayer(agreed.return_fee_payer ?? "");
    if (!rationale.trim() && agreed.rationale) {
      setRationale(agreed.rationale);
    }
    setSubmitError(null);
  }

  function applyJuryVerdictToForm() {
    if (!pendingJuryVerdict) return;
    setProposalId(undefined);
    setMode(pendingJuryVerdict.mode);
    setCustomBuyerAmount(formatBaseUnitsInput(pendingJuryVerdict.buyerShare));
    setNeedsReturn(canReturn && pendingJuryVerdict.needsReturn);
    setReturnFeePayer(pendingJuryVerdict.returnFeePayer);
    setRationale(pendingJuryVerdict.rationale);
    setSubmitError(null);
  }

  function openConfirmForJuryVerdict() {
    if (!pendingJuryVerdict || submitting) return;
    applyJuryVerdictToForm();
    const effectiveNeedsReturn = canReturn && pendingJuryVerdict.needsReturn;
    setPendingConfirm({
      buyerShare: pendingJuryVerdict.buyerShare,
      needsReturn: effectiveNeedsReturn,
      rationale: pendingJuryVerdict.rationale,
      returnFeePayer:
        effectiveNeedsReturn && pendingJuryVerdict.returnFeePayer
          ? pendingJuryVerdict.returnFeePayer
          : undefined,
      sourceLabel: `Phán quyết ${TERMS.JURY} (${pendingJuryVerdict.buyerVotes}-${pendingJuryVerdict.sellerVotes})`,
    });
    setConfirmOpen(true);
  }

  async function executeConfirmedDecision() {
    if (!pendingConfirm || submitting) return;
    setSubmitError(null);
    setNeedsReauth(false);
    setSubmitting(true);
    try {
      const res = await escrowService.invokeAction(order!.id, user.address, {
        action: "decide",
        revision: order!.revision,
        rationale: pendingConfirm.rationale,
        buyerShare: pendingConfirm.buyerShare,
        needsReturn: pendingConfirm.needsReturn,
        proposalId: pendingConfirm.proposalId,
        returnFeePayer: pendingConfirm.needsReturn
          ? pendingConfirm.returnFeePayer
          : undefined,
      });
      setConfirmOpen(false);
      setSubmittedHash(res.hash);
      pushToast({
        tone: "emerald",
        title: "Đã ký & thực thi phán quyết thành công",
        description: `Lệnh quyết toán cho hồ sơ ${truncateMiddle(order!.id, 6, 4)} đã được gửi lên mạng Stellar.`,
      });
      await refresh();
    } catch (err) {
      setConfirmOpen(false);
      if (isFreshAuthError(err)) {
        clearFreshAuthRecord(user.address);
        setNeedsReauth(true);
      }
      setSubmitError(
        errorMessage(err, "Không thể ký thực thi phán quyết trên Stellar.")
      );
    } finally {
      setSubmitting(false);
    }
  }

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setNeedsReauth(false);

    if (!computedShares?.valid) {
      setSubmitError(computedShares?.error ?? `Số ${assetCode} không hợp lệ.`);
      return;
    }

    const effectiveNeedsReturn = canReturn && needsReturn;
    if (
      proposalId &&
      (!agreed ||
        proposalId !== agreed.id ||
        computedShares.buyerBaseUnits !== agreed.buyer_share ||
        effectiveNeedsReturn !== Boolean(agreed.needs_return) ||
        (effectiveNeedsReturn ? returnFeePayer || null : null) !==
          agreed.return_fee_payer)
    ) {
      setSubmitError(
        "Phân bổ cần khớp phương án đã được hai bên đồng ý. Hãy áp dụng lại hoặc bỏ chọn phương án thỏa thuận."
      );
      return;
    }
    if (effectiveNeedsReturn && BigInt(computedShares.buyerBaseUnits) <= 0n) {
      setSubmitError(
        `Phán quyết yêu cầu trả hàng bắt buộc phải có khoản hoàn Người mua > 0 ${assetCode}.`
      );
      return;
    }

    if (!rationale.trim()) {
      setSubmitError("Vui lòng nhập căn cứ phán quyết trước khi ký.");
      return;
    }

    setPendingConfirm({
      buyerShare: computedShares.buyerBaseUnits,
      needsReturn: effectiveNeedsReturn,
      rationale: rationale.trim(),
      proposalId,
      returnFeePayer:
        effectiveNeedsReturn && returnFeePayer ? returnFeePayer : undefined,
      sourceLabel: proposalId
        ? "Phương án thỏa thuận đã được hai bên đồng ý"
        : "Phán quyết của Trọng tài viên",
    });
    setConfirmOpen(true);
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
          { label: "Thực thi phán quyết" },
        ]}
      />

      <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface-lowest p-4 shadow-card sm:flex-row sm:items-center">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild className="min-h-9">
              <Link href={VPAY_ROUTES.ARBITRATION_CASE(order.id)}>
                <ArrowLeft className="h-4 w-4" />
                Về hồ sơ
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild className="min-h-9">
              <Link href={VPAY_ROUTES.ARBITRATION_PREPARE(order.id)}>
                <FileSearch className="h-4 w-4" />
                Quay lại Chuẩn bị & Dự thảo
              </Link>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <CopyableId value={order.id} label="mã giao dịch" />
            <StatusBadge status={order.phase} />
            <Badge variant="secondary" className="font-mono-tabular">
              Phiên bản #{order.revision}
            </Badge>
          </div>
          <h2 className="text-base font-bold text-vpay-ink">
            {order.terms.title}
          </h2>
        </div>

        <EscrowAmount
          amount={principalMinor}
          asset={assetCode}
          vndAmount={lockedVndTotal}
          indicativeFxRate={lockedVndTotal ? undefined : fxRateNum}
          indicativeFxDen={fxRateDen}
          vndLabelMode={vndInfo.mode}
          size="lg"
          showNetwork
        />
      </div>

      {!canExecute ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Không thể thực thi phán quyết ở trạng thái hiện tại</AlertTitle>
          <AlertDescription className="mt-2 space-y-3">
            <p>
              {declined
                ? "Bạn đã từ chối phân công cho phiên bản giao dịch này."
                : !isAssigned
                  ? "Ví hiện tại không phải Trọng tài viên được phân công cho hồ sơ này."
                  : `Giao dịch đang ở trạng thái "${phaseLabel(order.phase)}", không nằm trong giai đoạn phân xử.`}
            </p>
            <Button variant="outline" size="sm" asChild className="min-h-9">
              <Link href={VPAY_ROUTES.ARBITRATION_CASE(order.id)}>
                Quay lại chi tiết hồ sơ
              </Link>
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <form onSubmit={handleOpenConfirm} className="space-y-6">
          <FreshAuthPrompt
            address={user.address}
            connect={session.connect}
            reactiveRequired={needsReauth}
            onReauthenticated={() => setNeedsReauth(false)}
          />

          {prefilledFromDraftAt && (
            <Alert variant="emerald">
              <CheckCircle2 className="h-4 w-4" />
              <AlertTitle>Đã điền sẵn từ bản dự thảo gần nhất</AlertTitle>
              <AlertDescription className="text-xs">
                Hệ thống đã tự động nạp phương án phân bổ và căn cứ từ bản dự thảo
                lưu lúc {formatUnixTimestampVi(prefilledFromDraftAt)}. Hãy kiểm tra lại
                trước khi xác nhận ký.
              </AlertDescription>
            </Alert>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Gavel className="h-4 w-4 text-vpay-emerald" />
                1. Chọn phương án phân bổ tiền ký quỹ ({assetCode})
              </CardTitle>
              <CardDescription>
                Mọi lệnh phân xử đều hiển thị bảng tóm tắt số tiền hai bên kèm quy đổi
                VND để kiểm tra trước khi ký ví Varial.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {pendingJuryVerdict?.isPendingOnchain && (
                <div className="space-y-3 rounded-xl border border-vpay-emerald/40 bg-vpay-emerald/5 p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-vpay-emerald-deep">
                      <Users className="h-4 w-4 text-vpay-emerald" />
                      Phán quyết {TERMS.JURY} ({pendingJuryVerdict.buyerVotes}-
                      {pendingJuryVerdict.sellerVotes})
                    </div>
                    <Badge variant="warning" className="text-[11px]">
                      Chờ thực thi trên chuỗi
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs leading-relaxed text-vpay-ink">
                    <span>Hồ sơ Hội đồng</span>
                    <CopyableId value={pendingJuryVerdict.caseId} label="mã hồ sơ Hội đồng" />
                    <span>
                      đã chốt kết quả:{" "}
                      <strong>
                        {pendingJuryVerdict.winnerSide === "SELLER"
                          ? "Người bán thắng"
                          : "Người mua thắng"}
                      </strong>{" "}
                      · Người mua nhận{" "}
                      <strong>
                        {formatAssetFromBaseUnits(
                          pendingJuryVerdict.buyerShare,
                          assetCode,
                          { showUnit: true }
                        )}
                      </strong>{" "}
                      ·{" "}
                      {canReturn && pendingJuryVerdict.needsReturn
                        ? "Yêu cầu trả hàng trước khi hoàn tiền"
                        : "Quyết toán trực tiếp"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="accent"
                      disabled={submitting}
                      onClick={openConfirmForJuryVerdict}
                      className="min-h-9"
                    >
                      <Gavel className="h-3.5 w-3.5" />
                      Kiểm tra & Ký phán quyết Hội đồng
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={submitting}
                      onClick={applyJuryVerdictToForm}
                      className="min-h-9"
                    >
                      Điền sẵn vào biểu mẫu
                    </Button>
                  </div>
                </div>
              )}

              {proposalError && (
                <Alert variant="destructive">
                  <AlertDescription>{proposalError}</AlertDescription>
                </Alert>
              )}

              {agreed && (
                <div className="space-y-2.5 rounded-xl border border-border bg-surface-low/50 p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-vpay-ink">
                      Hai bên đã đồng ý phương án thỏa thuận
                    </p>
                    <CopyableId value={agreed.id} label="mã phương án thỏa thuận" />
                  </div>
                  <p className="text-xs text-vpay-muted">
                    Người mua nhận{" "}
                    <strong className="text-vpay-ink">
                      {formatAssetFromBaseUnits(agreed.buyer_share, assetCode, {
                        showUnit: true,
                      })}
                    </strong>{" "}
                    · {agreed.needs_return ? "Có yêu cầu trả hàng" : "Quyết toán trực tiếp"}
                  </p>
                  <p className="whitespace-pre-wrap break-words rounded-lg border border-border bg-surface-lowest p-2.5 text-xs text-vpay-ink">
                    {agreed.rationale}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-9"
                    onClick={
                      proposalId === agreed.id
                        ? () => {
                            setProposalId(undefined);
                          }
                        : useAgreedProposal
                    }
                  >
                    {proposalId === agreed.id
                      ? "Bỏ chọn phương án thỏa thuận"
                      : "Áp dụng phương án đã đồng ý"}
                  </Button>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                {(
                  [
                    {
                      key: "REFUND_BUYER",
                      title: `${TERMS.REFUND} 100% Người mua`,
                      desc: "Hoàn trả toàn bộ giá trị ký quỹ cho Người mua",
                    },
                    {
                      key: "RELEASE_SELLER",
                      title: `${TERMS.RELEASE} 100% Người bán`,
                      desc: "Giải ngân toàn bộ giá trị ký quỹ cho Người bán",
                    },
                    {
                      key: "SPLIT",
                      title: `${TERMS.SPLIT} theo tỷ lệ`,
                      desc: `Nhập chính xác số ${assetCode} hoàn cho Người mua`,
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={mode === item.key}
                    onClick={() => {
                      setMode(item.key);
                      setProposalId(undefined);
                      if (item.key === "RELEASE_SELLER") {
                        setNeedsReturn(false);
                        setReturnFeePayer("");
                      }
                    }}
                    className={`min-h-11 rounded-xl border p-4 text-left transition-all ${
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
                  <Label htmlFor="exec-buyer-amount">
                    Số {assetCode} hoàn về Người mua (tổng{" "}
                    {formatAssetFromBaseUnits(principalMinor, assetCode, {
                      showUnit: true,
                    })}
                    )
                  </Label>
                  <Input
                    id="exec-buyer-amount"
                    inputMode="decimal"
                    value={customBuyerAmount}
                    onChange={(e) => {
                      setCustomBuyerAmount(e.target.value);
                      setProposalId(undefined);
                    }}
                    placeholder="0"
                    required
                  />
                </div>
              )}

              {computedShares?.valid ? (
                <PayoutSplitSummary
                  asset={assetCode}
                  totalBaseUnits={principalMinor}
                  buyerBaseUnits={computedShares.buyerBaseUnits}
                  vndTotal={lockedVndTotal}
                  fxRateNum={fxRateNum}
                  fxRateDen={fxRateDen}
                  needsReturn={canReturn ? needsReturn : false}
                />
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
                    onCheckedChange={(v) => {
                      setNeedsReturn(Boolean(v));
                      setProposalId(undefined);
                      if (!v) setReturnFeePayer("");
                    }}
                  />
                  <Label
                    htmlFor="exec-needs-return"
                    className="cursor-pointer text-xs leading-relaxed text-vpay-ink"
                  >
                    Yêu cầu Người mua hoàn trả hàng trước khi giải ngân hoàn tiền (chuyển
                    sang trạng thái chờ trả hàng).
                  </Label>
                </div>
              )}

              {canReturn && needsReturn && (
                <div className="space-y-1.5">
                  <Label htmlFor="decision-return-fee">
                    Bên chịu phí vận chuyển hàng hoàn
                  </Label>
                  <select
                    id="decision-return-fee"
                    className="block min-h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                    value={returnFeePayer}
                    onChange={(event) => {
                      const value = event.target.value;
                      setReturnFeePayer(
                        value === "buyer" || value === "seller" ? value : ""
                      );
                      setProposalId(undefined);
                    }}
                  >
                    <option value="">Theo điều khoản đã cam kết</option>
                    <option value="buyer">Người mua chịu phí hoàn hàng</option>
                    <option value="seller">Người bán chịu phí hoàn hàng</option>
                  </select>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                2. Căn cứ kết luận & Ký xác nhận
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
                  placeholder={`Ghi rõ lý do, chứng cứ đã thẩm định và cơ sở phân bổ ${assetCode}...`}
                  required
                />
              </div>

              <TechDetails>
                <p>
                  Lệnh thực thi sẽ gọi hàm phân xử on-chain trên hợp đồng ký quỹ cho
                  phiên bản hồ sơ <code className="font-mono-tabular">#{order.revision}</code>{" "}
                  và ghi nhận hàm băm lý do lên sổ cái.
                </p>
                {proposalId && (
                  <p>
                    Mã thỏa thuận đính kèm:{" "}
                    <code className="font-mono-tabular">{proposalId}</code>
                  </p>
                )}
              </TechDetails>

              {submitError && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>Ký phán quyết thất bại</AlertTitle>
                  <AlertDescription className="space-y-2 text-xs">
                    <p>{submitError}</p>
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

              {submittedHash && (
                <Alert variant="emerald">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertTitle>Đã gửi phán quyết lên mạng Stellar</AlertTitle>
                  <AlertDescription className="mt-2 flex flex-wrap items-center gap-3">
                    <StellarTxBadge hash={submittedHash} label="Biên nhận" />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-9"
                      onClick={() =>
                        router.push(VPAY_ROUTES.ARBITRATION_CASE(order.id))
                      }
                    >
                      Về chi tiết hồ sơ
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <Button variant="outline" size="sm" asChild className="min-h-10">
                  <Link href={VPAY_ROUTES.ARBITRATION_PREPARE(order.id)}>
                    <ArrowLeft className="h-4 w-4" />
                    Quay lại Chuẩn bị phán quyết
                  </Link>
                </Button>
                <Button
                  type="submit"
                  variant="accent"
                  disabled={submitting || !computedShares?.valid}
                  className="min-h-10"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {submitting
                    ? "Đang chuẩn bị & ký Varial..."
                    : "Xem tóm tắt & Ký phán quyết"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
      )}

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        tone="financial"
        title="Xác nhận ký thực thi phán quyết"
        description={
          pendingConfirm
            ? `${pendingConfirm.sourceLabel} • Hồ sơ ${truncateMiddle(order.id, 6, 4)}`
            : undefined
        }
        confirmLabel="Ký & Thực thi trên Stellar"
        busy={submitting}
        onConfirm={executeConfirmedDecision}
        acknowledgeLabel="Tôi xác nhận đã kiểm tra kỹ khoản chia cho Người mua, Người bán (cùng quy đổi VND), điều kiện hoàn hàng và căn cứ phán quyết."
      >
        {pendingConfirm && (
          <div className="space-y-3">
            <PayoutSplitSummary
              asset={assetCode}
              totalBaseUnits={principalMinor}
              buyerBaseUnits={pendingConfirm.buyerShare}
              vndTotal={lockedVndTotal}
              fxRateNum={fxRateNum}
              fxRateDen={fxRateDen}
              needsReturn={pendingConfirm.needsReturn}
            />

            {pendingConfirm.needsReturn && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
                <strong>Nghĩa vụ trả hàng:</strong> Người mua phải gửi hoàn trả hàng
                trước khi nhận tiền. Phí hoàn hàng:{" "}
                <strong>
                  {pendingConfirm.returnFeePayer === "buyer"
                    ? "Người mua chịu"
                    : pendingConfirm.returnFeePayer === "seller"
                      ? "Người bán chịu"
                      : "Theo điều khoản hợp đồng"}
                </strong>
                .
              </div>
            )}

            <div className="space-y-1 rounded-lg border border-border bg-surface-lowest p-3 text-xs">
              <div className="font-semibold text-vpay-muted">Căn cứ phán quyết</div>
              <p className="whitespace-pre-wrap break-words text-vpay-ink">
                {pendingConfirm.rationale}
              </p>
            </div>
          </div>
        )}
      </ConfirmActionDialog>
    </div>
  );
}
