"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Clock,
  Gavel,
  Lock,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Scale,
  SendToBack,
  ShieldCheck,
  UserCheck,
  Users,
  Loader2,
  AlertCircle,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { formatUnixTimestampVi } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { ApiFailure } from "@/services/stellar.service";
import { cn } from "@/lib/utils";
import type {
  JuryCaseStatusDTO,
  JuryCourtroomDTO,
  JurySide,
} from "@/types/vpay";
import { JuryEvidenceViewer } from "@/components/features/jury/JuryEvidenceViewer";
import {
  computeVoteCommitmentHash,
  formatUsdcMinor,
  generateVoteSalt,
  getAssignmentStatusMeta,
  getCountdownInfo,
  getJuryErrorMessage,
  getJuryStatusMeta,
  getSideLabel,
} from "@/components/features/jury/jury-helpers";

interface JuryCaseViewProps {
  caseId: string;
}

const TRACKER_STAGES = [
  { key: "Open", label: "Mở hồ sơ", hint: "Ẩn danh thông tin" },
  { key: "Juror_Selection", label: "Chọn 9 thẩm phán", hint: "Rút thăm ngẫu nhiên" },
  { key: "Voting_Hidden", label: "Xét xử & Bỏ phiếu kín", hint: "Niêm phong phiếu" },
  { key: "Tallying", label: "Tổng hợp kết quả", hint: "Kiểm phiếu tự động" },
  { key: "Resolved", label: "Đã có phán quyết", hint: "Cập nhật ký quỹ" },
] as const;

function JuryCaseLoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-5 w-64" />
        <Skeleton className="h-8 w-28" />
      </div>
      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex gap-2">
            <Skeleton className="h-6 w-36" />
            <Skeleton className="h-6 w-28" />
          </div>
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-20 w-full" />
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-12">
        <Skeleton className="h-80 rounded-xl lg:col-span-7" />
        <Skeleton className="h-80 rounded-xl lg:col-span-5" />
      </div>
    </div>
  );
}

export function JuryCaseView({ caseId }: JuryCaseViewProps) {
  const [courtroom, setCourtroom] = useState<JuryCourtroomDTO | null>(null);
  const [caseStatus, setCaseStatus] = useState<JuryCaseStatusDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<number | null>(null);
  const [nowUnix, setNowUnix] = useState(() => Math.floor(Date.now() / 1000));

  // Blind vote state
  const [selectedChoice, setSelectedChoice] = useState<JurySide | null>(null);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [confirmAckChecked, setConfirmAckChecked] = useState(false);
  const [submittingVote, setSubmittingVote] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [sealedToast, setSealedToast] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => {
      setNowUnix(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(t);
  }, []);

  const loadData = useCallback(async () => {
    setError(null);
    setErrorCode(null);
    try {
      const [statusRes, courtroomRes] = await Promise.all([
        escrowService.jury.getCaseStatus(caseId).catch((err) => {
          if (err instanceof ApiFailure && err.status === 404) throw err;
          return null;
        }),
        escrowService.jury.getCourtroom(caseId).catch((err) => {
          if (err instanceof ApiFailure && (err.status === 403 || err.status === 404)) {
            return null;
          }
          throw err;
        }),
      ]);

      if (!statusRes && !courtroomRes) {
        setErrorCode(404);
        setError("Không tìm thấy hồ sơ Hội đồng 9 người hoặc bạn không có quyền xem.");
        return;
      }

      setCaseStatus(statusRes);
      setCourtroom(courtroomRes);
    } catch (err) {
      if (err instanceof ApiFailure) {
        setErrorCode(err.status);
        setError(err.message);
      } else {
        setError(
          getJuryErrorMessage(err, "Không thể tải thông tin vụ án Hội đồng.")
        );
      }
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    void loadData();
    const poll = window.setInterval(() => {
      void loadData();
    }, 15000);
    return () => window.clearInterval(poll);
  }, [loadData]);

  const handleConfirmSealedVote = async () => {
    if (!courtroom || !selectedChoice || !confirmAckChecked) return;
    setVoteError(null);
    setSubmittingVote(true);

    try {
      const salt = generateVoteSalt();
      const jurorAccountId =
        courtroom.jurorAccountId ?? courtroom.accountId ?? "";
      const commitmentHash = jurorAccountId
        ? await computeVoteCommitmentHash(
            courtroom.caseId,
            jurorAccountId,
            selectedChoice,
            salt
          )
        : await computeVoteCommitmentHash(
            courtroom.caseId,
            "self",
            selectedChoice,
            salt
          );

      await escrowService.jury.commitVote(courtroom.caseId, {
        commitmentHash,
        choice: selectedChoice,
        salt,
      });

      setConfirmModalOpen(false);
      setSealedToast("Phiếu bầu đã được niêm phong ẩn danh");
      await loadData();
    } catch (err) {
      setVoteError(
        getJuryErrorMessage(
          err,
          "Không thể gửi phiếu bầu niêm phong. Vui lòng thử lại."
        )
      );
    } finally {
      setSubmittingVote(false);
    }
  };

  if (loading) {
    return <JuryCaseLoadingSkeleton />;
  }

  if (error || (!courtroom && !caseStatus)) {
    return (
      <StateDisplay
        variant={
          errorCode === 403
            ? "forbidden"
            : errorCode === 404
              ? "not_found"
              : "error"
        }
        description={error ?? undefined}
        actionLabel="Thử tải lại"
        onAction={() => {
          setLoading(true);
          void loadData();
        }}
        secondaryActionLabel="Về Bảng tin Hội đồng"
        secondaryActionHref={VPAY_ROUTES.APP_JURY}
      />
    );
  }

  const effectiveStatus = courtroom?.status ?? caseStatus?.status ?? "Open";
  const statusMeta = getJuryStatusMeta(effectiveStatus);
  const activeTitle =
    courtroom?.redactedTitle ?? caseStatus?.redactedTitle ?? "Hồ sơ tranh chấp";
  const activeSummary =
    courtroom?.redactedSummary ?? caseStatus?.redactedSummary ?? "";
  const activeCategory = courtroom?.category ?? caseStatus?.category ?? "Tranh chấp";
  const activeDealId = courtroom?.dealId ?? caseStatus?.dealId ?? "";

  const votingCountdown = getCountdownInfo(
    courtroom?.votingDeadline ?? caseStatus?.votingDeadline,
    nowUnix
  );

  const canCastVote =
    courtroom !== null &&
    courtroom.status === "Voting_Hidden" &&
    courtroom.myAssignmentStatus === "ACCEPTED" &&
    courtroom.myCommit === null &&
    !votingCountdown.expired;

  const isWaitingForAllNine =
    courtroom !== null &&
    courtroom.status === "Juror_Selection" &&
    courtroom.myAssignmentStatus === "ACCEPTED";

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap items-center gap-1.5 text-xs text-vpay-muted">
          <Link href={VPAY_ROUTES.APP_JURY} className="hover:text-vpay-ink">
            Hội đồng Cộng đồng
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-mono-tabular font-semibold text-vpay-ink">
            Hồ sơ #{caseId.slice(0, 8)}
          </span>
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={VPAY_ROUTES.APP_JURY}>
              <ArrowLeft className="h-3.5 w-3.5" />
              Bảng tin Hội đồng
            </Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadData()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Cập nhật trạng thái
          </Button>
        </div>
      </div>

      {/* Sealed Confirmation Toast */}
      {sealedToast && (
        <Alert variant="emerald" className="border-vpay-emerald/40 bg-vpay-emerald/10">
          <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
          <AlertTitle>{sealedToast}</AlertTitle>
          <AlertDescription className="text-xs">
            Lựa chọn của bạn đã được mã hóa niêm phong an toàn và sẽ chỉ được mở
            cùng lúc khi đủ 9 phiếu hoặc đến hạn tổng hợp.
          </AlertDescription>
        </Alert>
      )}

      {/* Case Overview Banner */}
      <Card className="border-border shadow-card">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusMeta.badgeVariant}>{statusMeta.label}</Badge>
              <Badge variant="outline">{activeCategory}</Badge>
              {courtroom && (
                <Badge
                  variant={getAssignmentStatusMeta(courtroom.myAssignmentStatus).variant}
                >
                  {getAssignmentStatusMeta(courtroom.myAssignmentStatus).label}
                </Badge>
              )}
            </div>

            {effectiveStatus === "Voting_Hidden" && (
              <Badge
                variant={votingCountdown.expired ? "destructive" : "warning"}
                className="font-mono-tabular"
              >
                <Clock className="h-3 w-3" />
                {votingCountdown.expired
                  ? "Đã hết hạn bỏ phiếu"
                  : `Thời hạn bỏ phiếu: ${votingCountdown.label}`}
              </Badge>
            )}
          </div>

          <CardTitle className="mt-2 text-xl">{activeTitle}</CardTitle>
          <CardDescription>{statusMeta.description}</CardDescription>
        </CardHeader>

        {/* 5-Stage Progress Tracker (Always safe: NO juror identities or live vote split) */}
        {caseStatus && (
          <CardContent className="border-t border-border/70 bg-surface-low/40 pt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-vpay-ink">
                Tiến trình Hội đồng 9 Thẩm phán
              </span>
              <div className="flex flex-wrap items-center gap-3 text-vpay-muted">
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5 text-vpay-emerald" />
                  Đã nhận án:{" "}
                  <strong className="font-mono-tabular text-vpay-ink">
                    {caseStatus.selectedCount}/{caseStatus.requiredJurors}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Lock className="h-3.5 w-3.5 text-vpay-emerald" />
                  Phiếu đã niêm phong:{" "}
                  <strong className="font-mono-tabular text-vpay-ink">
                    {caseStatus.committedCount}/{caseStatus.requiredJurors}
                  </strong>
                </span>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-5">
              {TRACKER_STAGES.map((stage, idx) => {
                const completed = statusMeta.stepIndex > idx || effectiveStatus === "Resolved";
                const current = statusMeta.stepIndex === idx && effectiveStatus !== "Resolved";
                return (
                  <div
                    key={stage.key}
                    className={cn(
                      "rounded-lg border p-2.5 text-xs transition-colors",
                      completed
                        ? "border-vpay-emerald/35 bg-vpay-emerald/10 text-vpay-emerald-deep"
                        : current
                          ? "border-primary bg-primary text-white shadow-sm"
                          : "border-border bg-surface-lowest text-vpay-muted"
                    )}
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>
                        {idx + 1}. {stage.label}
                      </span>
                      {completed && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                    </div>
                    <div
                      className={cn(
                        "mt-0.5 text-[11px]",
                        current ? "text-white/80" : "opacity-80"
                      )}
                    >
                      {stage.hint}
                    </div>
                  </div>
                );
              })}
            </div>

            <Progress
              value={
                effectiveStatus === "Resolved"
                  ? 100
                  : Math.max(15, ((statusMeta.stepIndex + 0.5) / 5) * 100)
              }
              className="mt-3 h-2"
            />
          </CardContent>
        )}
      </Card>

      {/* Final Verdict Result Card (For Buyer, Seller & Seated Jurors once Resolved) */}
      {effectiveStatus === "Resolved" &&
        (caseStatus?.winnerSide || courtroom?.revealedOutcome) && (
          <Card className="border-2 border-vpay-emerald/40 bg-vpay-emerald/5 shadow-card">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="emerald">
                  <Scale className="h-3.5 w-3.5" />
                  Phán quyết chính thức của Hội đồng 9 người
                </Badge>
                {(caseStatus?.resolvedAt ?? courtroom?.revealedOutcome?.resolvedAt) && (
                  <span className="text-xs text-vpay-muted">
                    Chốt lúc{" "}
                    {formatUnixTimestampVi(
                      (caseStatus?.resolvedAt ??
                        courtroom?.revealedOutcome?.resolvedAt) as number
                    )}
                  </span>
                )}
              </div>
              <CardTitle className="mt-2 text-2xl text-vpay-emerald-deep">
                {getSideLabel(
                  courtroom?.revealedOutcome?.winnerSide ?? caseStatus?.winnerSide
                )}
              </CardTitle>
              <CardDescription className="text-vpay-ink">
                Kết quả kiểm phiếu kín:{" "}
                <strong className="font-mono-tabular">
                  Người mua{" "}
                  {courtroom?.revealedOutcome?.buyerVotes ??
                    caseStatus?.buyerVotes ??
                    0}{" "}
                  —{" "}
                  {courtroom?.revealedOutcome?.sellerVotes ??
                    caseStatus?.sellerVotes ??
                    0}{" "}
                  Người bán
                </strong>
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Next Step for Buyer / Seller */}
              {caseStatus?.settlementAction === "RELEASE_TO_SELLER" && (
                <Alert variant="emerald">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertTitle>Bước tiếp theo: Giải ngân cho Người bán</AlertTitle>
                  <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>
                      Hội đồng đã kết luận phần thắng thuộc về Người bán. Khoản ký
                      quỹ giao dịch được giải ngân theo kết quả phán quyết.
                    </span>
                    {activeDealId && (
                      <Button size="sm" variant="outline" asChild>
                        <Link href={VPAY_ROUTES.APP_TX_DETAIL(activeDealId)}>
                          Xem chi tiết giao dịch
                        </Link>
                      </Button>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {caseStatus?.settlementAction === "PENDING_RETURN" && (
                <Alert variant="warning">
                  <RotateCcw className="h-4 w-4" />
                  <AlertTitle>
                    Bước tiếp theo: Người mua gửi trả hàng (Pending Return)
                  </AlertTitle>
                  <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>
                      Hội đồng kết luận Người mua thắng. Giao dịch đã chuyển sang
                      giai đoạn chờ trả hàng: Người mua vui lòng khai báo vận đơn
                      hoàn trả để hoàn tất hoàn tiền ký quỹ.
                    </span>
                    {activeDealId && (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="accent" asChild>
                          <Link
                            href={VPAY_ROUTES.APP_DISPUTE_RETURN_SUBMIT(
                              activeDealId
                            )}
                          >
                            <SendToBack className="h-3.5 w-3.5" />
                            Khai vận đơn hoàn trả
                          </Link>
                        </Button>
                        <Button size="sm" variant="outline" asChild>
                          <Link href={VPAY_ROUTES.APP_DISPUTE_RETURN(activeDealId)}>
                            <PackageCheck className="h-3.5 w-3.5" />
                            Theo dõi hoàn hàng
                          </Link>
                        </Button>
                      </div>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {caseStatus?.settlementAction === "REFUND_TO_BUYER" && (
                <Alert variant="emerald">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertTitle>Bước tiếp theo: Hoàn tiền cho Người mua</AlertTitle>
                  <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>
                      Hội đồng đã xác nhận hoàn trả toàn bộ khoản ký quỹ về cho
                      Người mua.
                    </span>
                    {activeDealId && (
                      <Button size="sm" variant="outline" asChild>
                        <Link href={VPAY_ROUTES.APP_TX_DETAIL(activeDealId)}>
                          Xem biên nhận giao dịch
                        </Link>
                      </Button>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {/* Seated Juror Settlement Summary */}
              {courtroom?.revealedOutcome && (
                <div className="grid gap-3 rounded-xl border border-vpay-emerald/30 bg-surface-lowest p-4 text-xs sm:grid-cols-3">
                  <div>
                    <div className="text-vpay-muted">Phiếu bầu của bạn</div>
                    <div className="mt-0.5 font-semibold text-vpay-ink">
                      {getSideLabel(courtroom.revealedOutcome.myChoice)}
                    </div>
                  </div>
                  <div>
                    <div className="text-vpay-muted">Thù lao nhận được</div>
                    <div className="mt-0.5 font-mono-tabular font-bold text-vpay-emerald">
                      +{formatUsdcMinor(courtroom.revealedOutcome.myRewardMinor)}
                    </div>
                  </div>
                  <div>
                    <div className="text-vpay-muted">Trạng thái ký quỹ</div>
                    <div className="mt-0.5 font-semibold text-vpay-ink">
                      {BigInt(courtroom.revealedOutcome.mySlashedMinor || "0") >
                      0n ? (
                        <span className="text-vpay-danger">
                          Bị khấu trừ{" "}
                          {formatUsdcMinor(courtroom.revealedOutcome.mySlashedMinor)}
                        </span>
                      ) : (
                        <span className="text-vpay-emerald">
                          Đã hoàn mở khóa 100% ký quỹ
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

      {/* BLIND COURTROOM (Only rendered when caller is a seated Juror) */}
      {courtroom ? (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Anonymized Terms + PII-Redacted Evidence Viewer */}
          <div className="space-y-6 lg:col-span-7">
            <Card className="border-border shadow-card">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                    Tóm tắt điều khoản &amp; Nội dung khiếu nại ẩn danh
                  </CardTitle>
                  <Badge variant="outline">
                    {courtroom.buyerAlias} vs {courtroom.sellerAlias}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="rounded-lg border border-border bg-surface-low/60 p-3.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                    Nội dung khiếu nại (đã che PII)
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-vpay-ink">
                    {activeSummary}
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-border p-3 text-xs">
                    <div className="text-vpay-muted">Giá trị giao dịch</div>
                    <div className="mt-0.5 font-semibold text-vpay-ink">
                      {courtroom.redactedTerms.amountBand} (SL:{" "}
                      {courtroom.redactedTerms.quantity})
                    </div>
                  </div>
                  <div className="rounded-lg border border-border p-3 text-xs">
                    <div className="text-vpay-muted">Tình trạng cam kết</div>
                    <div className="mt-0.5 font-semibold text-vpay-ink">
                      {courtroom.redactedTerms.condition || "Theo mô tả đơn"}
                    </div>
                  </div>
                </div>

                {courtroom.redactedTerms.commitments && (
                  <div className="rounded-lg border border-border p-3 text-xs">
                    <div className="font-semibold text-vpay-muted">
                      Cam kết chất lượng của hai bên
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-vpay-ink">
                      {courtroom.redactedTerms.commitments}
                    </p>
                  </div>
                )}

                {courtroom.redactedTerms.returnTerms && (
                  <div className="rounded-lg border border-border p-3 text-xs">
                    <div className="font-semibold text-vpay-muted">
                      Điều khoản hoàn trả đã thỏa thuận
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-vpay-ink">
                      {courtroom.redactedTerms.returnTerms}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            <JuryEvidenceViewer
              caseId={courtroom.caseId}
              evidence={courtroom.evidence}
              watermarkText={courtroom.watermarkText}
            />
          </div>

          {/* Right: Blind Vote Panel */}
          <div className="space-y-4 lg:col-span-5">
            <Card className="border-2 border-primary/20 shadow-elevated">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Gavel className="h-4 w-4 text-vpay-emerald" />
                  Phòng bỏ phiếu kín (Blind Vote)
                </CardTitle>
                <CardDescription className="text-xs">
                  Phiếu bầu được niêm phong ẩn danh. Không thẩm phán nào thấy được
                  phiếu của người khác trước khi kết thúc.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface-low/60 p-3 text-xs">
                  <div>
                    <div className="text-vpay-muted">Ký quỹ đang khóa</div>
                    <div className="mt-0.5 font-mono-tabular font-bold text-vpay-ink">
                      {formatUsdcMinor(courtroom.myStakeLockedMinor)}
                    </div>
                  </div>
                  <div>
                    <div className="text-vpay-muted">Thù lao cơ bản</div>
                    <div className="mt-0.5 font-mono-tabular font-bold text-vpay-emerald">
                      +{formatUsdcMinor(courtroom.estimatedBaseRewardMinor)}
                    </div>
                  </div>
                </div>

                {/* Case 1: Already committed blind vote */}
                {courtroom.myCommit ? (
                  <div className="space-y-3 rounded-xl border border-vpay-emerald/35 bg-vpay-emerald/5 p-4">
                    <div className="flex items-center gap-2 text-sm font-bold text-vpay-emerald-deep">
                      <Lock className="h-4 w-4 text-vpay-emerald" />
                      Phiếu bầu đã được niêm phong ẩn danh
                    </div>
                    <p className="text-xs leading-relaxed text-vpay-muted">
                      Hệ thống đã ghi nhận phiếu bầu niêm phong của bạn lúc{" "}
                      <strong>
                        {formatUnixTimestampVi(courtroom.myCommit.committedAt)}
                      </strong>
                      . Kết quả sẽ tự động mở và tất toán thù lao ngay khi đủ 9
                      phiếu hợp lệ.
                    </p>
                    <div className="rounded-lg border border-vpay-emerald/20 bg-surface-lowest px-3 py-2 text-[11px] text-vpay-muted">
                      Mã biên nhận niêm phong:{" "}
                      <span className="font-mono-tabular font-semibold text-vpay-ink">
                        VPAY-SEAL-{courtroom.myCommit.commitmentHash.slice(0, 10).toUpperCase()}
                      </span>
                    </div>
                  </div>
                ) : isWaitingForAllNine ? (
                  <Alert variant="warning">
                    <Clock className="h-4 w-4" />
                    <AlertTitle>Đang chờ đủ 9 thẩm phán vào phiên</AlertTitle>
                    <AlertDescription className="text-xs">
                      Bạn đã nhận án và khóa ký quỹ thành công. Ngay khi đủ 9 vị
                      trí chấp nhận, nút bỏ phiếu kín sẽ mở tự động để đảm bảo công
                      bằng.
                    </AlertDescription>
                  </Alert>
                ) : effectiveStatus === "Resolved" ? (
                  <Alert>
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertTitle>Phiên xử án đã đóng</AlertTitle>
                    <AlertDescription className="text-xs">
                      Vụ án đã hoàn tất tổng hợp phiếu bầu và công bố phán quyết.
                    </AlertDescription>
                  </Alert>
                ) : (
                  /* Case 2: Active Blind Vote Selection */
                  <div className="space-y-3">
                    <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                      Bước 1: Chọn phán quyết của bạn
                    </div>

                    <button
                      type="button"
                      disabled={!canCastVote}
                      onClick={() => setSelectedChoice("BUYER")}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-xl border-2 p-4 text-left transition-all",
                        selectedChoice === "BUYER"
                          ? "border-vpay-emerald bg-vpay-emerald/5 shadow-sm"
                          : "border-border bg-surface-lowest hover:border-vpay-outline"
                      )}
                    >
                      <div
                        className={cn(
                          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                          selectedChoice === "BUYER"
                            ? "border-vpay-emerald bg-vpay-emerald text-white"
                            : "border-vpay-outline"
                        )}
                      >
                        {selectedChoice === "BUYER" && (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                      </div>
                      <div>
                        <div className="text-sm font-bold text-vpay-ink">
                          Người mua thắng
                        </div>
                        <p className="mt-0.5 text-xs text-vpay-muted">
                          Chấp nhận khiếu nại của Người mua. Đơn hàng sẽ chuyển
                          sang quy trình trả hàng / hoàn tiền ký quỹ.
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={!canCastVote}
                      onClick={() => setSelectedChoice("SELLER")}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-xl border-2 p-4 text-left transition-all",
                        selectedChoice === "SELLER"
                          ? "border-vpay-emerald bg-vpay-emerald/5 shadow-sm"
                          : "border-border bg-surface-lowest hover:border-vpay-outline"
                      )}
                    >
                      <div
                        className={cn(
                          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                          selectedChoice === "SELLER"
                            ? "border-vpay-emerald bg-vpay-emerald text-white"
                            : "border-vpay-outline"
                        )}
                      >
                        {selectedChoice === "SELLER" && (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                      </div>
                      <div>
                        <div className="text-sm font-bold text-vpay-ink">
                          Người bán thắng
                        </div>
                        <p className="mt-0.5 text-xs text-vpay-muted">
                          Bác bỏ khiếu nại vì Người bán đã giao đúng cam kết. Tiền
                          ký quỹ sẽ được giải ngân cho Người bán.
                        </p>
                      </div>
                    </button>

                    {votingCountdown.expired && (
                      <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="text-xs">
                          Đã quá thời hạn bỏ phiếu cho phiên này.
                        </AlertDescription>
                      </Alert>
                    )}

                    <Button
                      type="button"
                      variant="accent"
                      className="w-full"
                      disabled={!canCastVote || !selectedChoice}
                      onClick={() => {
                        setVoteError(null);
                        setConfirmAckChecked(false);
                        setConfirmModalOpen(true);
                      }}
                    >
                      <Lock className="h-4 w-4" />
                      Tiếp tục: Xác nhận phán quyết
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        /* BUYER / SELLER / COMMUNITY OBSERVER VIEW (No Blind Courtroom access) */
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-8">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserCheck className="h-4 w-4 text-vpay-emerald" />
                Hồ sơ tóm tắt đã ẩn danh hóa
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="whitespace-pre-wrap rounded-xl border border-border bg-surface-low/60 p-4 text-sm leading-relaxed text-vpay-ink">
                {activeSummary}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs text-vpay-muted">
                <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                Để bảo vệ tính độc lập và chống thông đồng, danh tính 9 thẩm phán
                cũng như tỷ lệ phiếu bầu tạm thời luôn được ẩn tuyệt đối cho đến
                khi có phán quyết cuối cùng.
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-4">
            <CardHeader>
              <CardTitle className="text-base">Thông tin tiến độ</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-border/60 pb-2">
                <span className="text-vpay-muted">Vòng chọn hiện tại</span>
                <span className="font-mono-tabular font-semibold text-vpay-ink">
                  Vòng #{caseStatus?.selectionRound ?? 1}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-border/60 pb-2">
                <span className="text-vpay-muted">Số thẩm phán đã nhận án</span>
                <span className="font-mono-tabular font-semibold text-vpay-ink">
                  {caseStatus?.selectedCount ?? 0} /{" "}
                  {caseStatus?.requiredJurors ?? 9}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-border/60 pb-2">
                <span className="text-vpay-muted">Số phiếu đã niêm phong</span>
                <span className="font-mono-tabular font-semibold text-vpay-ink">
                  {caseStatus?.committedCount ?? 0} /{" "}
                  {caseStatus?.requiredJurors ?? 9}
                </span>
              </div>
              {activeDealId && (
                <Button variant="outline" size="sm" className="mt-2 w-full" asChild>
                  <Link href={VPAY_ROUTES.APP_DISPUTE_DETAIL(activeDealId)}>
                    Quay lại hồ sơ tranh chấp gốc
                  </Link>
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Step 2: 2-Step Confirmation Modal for Blind Vote */}
      <Dialog open={confirmModalOpen} onOpenChange={setConfirmModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-vpay-emerald" />
              Bước 2: Xác nhận phán quyết &amp; Niêm phong phiếu
            </DialogTitle>
            <DialogDescription>
              Sau khi gửi, phiếu bầu sẽ được niêm phong ẩn danh và không thể thay
              đổi.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/5 p-4">
              <div className="text-xs text-vpay-muted">Lựa chọn phán quyết</div>
              <div className="mt-1 text-lg font-bold text-vpay-emerald-deep">
                {getSideLabel(selectedChoice)}
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-vpay-emerald/20 pt-2 text-xs">
                <span className="text-vpay-muted">Số dư ký quỹ đang khóa:</span>
                <span className="font-mono-tabular font-semibold text-vpay-ink">
                  {formatUsdcMinor(courtroom?.myStakeLockedMinor)}
                </span>
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border p-3 text-xs leading-relaxed text-vpay-muted hover:bg-surface-low/50">
              <Checkbox
                checked={confirmAckChecked}
                onCheckedChange={(v) => setConfirmAckChecked(Boolean(v))}
                className="mt-0.5"
              />
              <span>
                Tôi xác nhận đã xem xét công tâm toàn bộ điều khoản và chứng cứ
                ẩn danh của vụ việc, đồng ý niêm phong phiếu bầu kín và giữ khóa
                khoản ký quỹ cho đến khi có kết quả cuối cùng.
              </span>
            </label>

            {voteError && (
              <Alert variant="destructive">
                <AlertDescription className="text-xs">{voteError}</AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={submittingVote}
              onClick={() => setConfirmModalOpen(false)}
            >
              Xem lại
            </Button>
            <Button
              type="button"
              variant="accent"
              disabled={!confirmAckChecked || submittingVote}
              onClick={() => void handleConfirmSealedVote()}
            >
              {submittingVote ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              Xác nhận phán quyết &amp; Niêm phong phiếu
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
