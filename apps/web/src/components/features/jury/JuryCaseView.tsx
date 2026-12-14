"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  EyeOff,
  Gavel,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Scale,
  ShieldCheck,
  Users,
  Wallet,
  XCircle,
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
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { useSession } from "@/components/live/session";
import { isNotFoundError } from "@/lib/errors";
import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import { ApiFailure } from "@/services/stellar.service";
import { cn } from "@/lib/utils";
import type {
  JuryCaseStatusDTO,
  JuryCourtroomDTO,
  JurySide,
  JuryVotePreflightDTO,
} from "@/types/vpay";
import { JuryEvidenceViewer } from "@/components/features/jury/JuryEvidenceViewer";
import {
  computeVoteCommitmentHash,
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
  { key: "Voting_Hidden", label: "Bỏ phiếu 3 ngày", hint: "Ẩn số lượng phiếu" },
  { key: "Tallying", label: "Tổng hợp kết quả", hint: "Kiểm phiếu hợp đồng" },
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
  const session = useSession();
  const { pushToast } = useToast();
  const [courtroom, setCourtroom] = useState<JuryCourtroomDTO | null>(null);
  const [caseStatus, setCaseStatus] = useState<JuryCaseStatusDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<number | null>(null);
  const [nowUnix, setNowUnix] = useState(() => Math.floor(Date.now() / 1000));

  // Contract-signed blind vote state (0 USDC stake)
  const [selectedChoice, setSelectedChoice] = useState<JurySide | null>(null);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [confirmAckChecked, setConfirmAckChecked] = useState(false);
  const [submittingVote, setSubmittingVote] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [sealedToast, setSealedToast] = useState<string | null>(null);
  const [lastVoteTxHash, setLastVoteTxHash] = useState<string | null>(null);

  // Wallet & preflight state
  const [selectedWallet, setSelectedWallet] = useState<string>("");
  const [preflight, setPreflight] = useState<JuryVotePreflightDTO | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [connectingWallet, setConnectingWallet] = useState(false);

  const linkedWallets = useMemo(() => {
    const list = new Set<string>();
    if (session.user?.wallets) {
      for (const w of session.user.wallets) {
        if (w) list.add(w);
      }
    }
    if (session.user?.address) list.add(session.user.address);
    if (preflight?.linkedWallets) {
      for (const w of preflight.linkedWallets) {
        if (w) list.add(w);
      }
    }
    if (courtroom?.voteWalletAddress) list.add(courtroom.voteWalletAddress);
    return Array.from(list);
  }, [
    session.user?.wallets,
    session.user?.address,
    preflight?.linkedWallets,
    courtroom?.voteWalletAddress,
  ]);

  const activeWallet =
    selectedWallet && linkedWallets.includes(selectedWallet)
      ? selectedWallet
      : linkedWallets[0] ?? "";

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
      let statusErr: unknown = null;
      let courtroomErr: unknown = null;
      const [statusRes, courtroomRes] = await Promise.all([
        escrowService.jury.getCaseStatus(caseId).catch((err) => {
          statusErr = err;
          return null;
        }),
        escrowService.jury.getCourtroom(caseId).catch((err) => {
          courtroomErr = err;
          return null;
        }),
      ]);

      if (!statusRes && !courtroomRes) {
        const isExpectedAuthOrNotFound = (e: unknown) =>
          e instanceof ApiFailure && (e.status === 403 || e.status === 404);

        if (statusErr && !isExpectedAuthOrNotFound(statusErr)) {
          if (statusErr instanceof ApiFailure) {
            setErrorCode(statusErr.status);
            setError(statusErr.message);
          } else {
            setError(
              getJuryErrorMessage(
                statusErr,
                `Không thể tải thông tin hồ sơ ${TERMS.JURY}.`
              )
            );
          }
          return;
        }
        if (courtroomErr && !isExpectedAuthOrNotFound(courtroomErr)) {
          if (courtroomErr instanceof ApiFailure) {
            setErrorCode(courtroomErr.status);
            setError(courtroomErr.message);
          } else {
            setError(
              getJuryErrorMessage(
                courtroomErr,
                `Không thể tải thông tin hồ sơ ${TERMS.JURY}.`
              )
            );
          }
          return;
        }
        if (
          (statusErr instanceof ApiFailure && statusErr.status === 403) ||
          (courtroomErr instanceof ApiFailure && courtroomErr.status === 403)
        ) {
          const msg =
            courtroomErr instanceof ApiFailure
              ? courtroomErr.message
              : statusErr instanceof ApiFailure
                ? statusErr.message
                : `Người mua và người bán của giao dịch không được phép xem khiếu nại hoặc bỏ phiếu trong phòng trọng tài.`;
          setErrorCode(403);
          setError(msg);
          return;
        }
        if (isNotFoundError(statusErr) || isNotFoundError(courtroomErr)) {
          setErrorCode(404);
          setError(`Không tìm thấy hồ sơ ${TERMS.JURY} này.`);
          return;
        }
        setErrorCode(404);
        setError(`Không tìm thấy hồ sơ ${TERMS.JURY} hoặc bạn không có quyền xem.`);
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
          getJuryErrorMessage(
            err,
            `Không thể tải thông tin vụ án ${TERMS.JURY}.`
          )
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

  const runPreflight = useCallback(
    async (walletAddress?: string) => {
      if (!courtroom) return;
      setPreflightLoading(true);
      setPreflightError(null);
      try {
        const res = await escrowService.jury.preflightVote(
          courtroom.caseId,
          walletAddress || undefined
        );
        setPreflight(res);
      } catch (err) {
        setPreflight(null);
        setPreflightError(
          getJuryErrorMessage(
            err,
            "Không thể kiểm tra ví Stellar trước khi ký xác nhận bỏ phiếu."
          )
        );
      } finally {
        setPreflightLoading(false);
      }
    },
    [courtroom]
  );

  useEffect(() => {
    if (!confirmModalOpen || !courtroom) return;
    void runPreflight(activeWallet || undefined);
  }, [confirmModalOpen, courtroom, activeWallet, runPreflight]);

  const handleConnectWallet = async () => {
    setVoteError(null);
    setPreflightError(null);
    setConnectingWallet(true);
    try {
      const addr = await session.connect();
      setSelectedWallet(addr);
      await runPreflight(addr);
    } catch (err) {
      setVoteError(
        getJuryErrorMessage(err, "Không thể liên kết ví Varial (Stellar).")
      );
    } finally {
      setConnectingWallet(false);
    }
  };

  const handleConfirmSealedVote = async () => {
    const targetWallet = preflight?.walletAddress || activeWallet;
    if (!courtroom || !selectedChoice || !confirmAckChecked || !targetWallet) {
      return;
    }
    setVoteError(null);
    setSubmittingVote(true);

    try {
      const salt = generateVoteSalt();
      const commitmentHash = await computeVoteCommitmentHash(
        courtroom.caseId,
        selectedChoice,
        salt
      );

      const res = await escrowService.jury.castVoteOnchain(courtroom.caseId, {
        walletAddress: targetWallet,
        choice: selectedChoice,
        salt,
        commitmentHash,
      });

      const txHash = res.voteTxHash || res.stakeTxHash || res.hash || null;
      if (txHash) {
        setLastVoteTxHash(txHash);
      }
      setConfirmModalOpen(false);
      setSealedToast("Phiếu bầu của bạn đã được ký xác nhận trên hợp đồng Soroban");
      pushToast({
        tone: "emerald",
        title: "Đã ký xác nhận phiếu bầu",
        description:
          "Phiếu bầu ẩn danh (0 USDC cược) đã được ghi nhận trên hợp đồng. Kết quả sẽ mở sau khi hết thời hạn 3 ngày.",
      });
      await loadData();
    } catch (err) {
      setVoteError(
        getJuryErrorMessage(
          err,
          `Không thể ký ${TERMS.VARIAL_WALLET} hoặc gửi giao dịch xác nhận hợp đồng. Vui lòng thử lại.`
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

  const effectiveStatus = courtroom?.status ?? caseStatus?.status ?? "Voting_Hidden";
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
    courtroom.myCommit === null &&
    !votingCountdown.expired;

  const effectiveVoteTxHash = courtroom?.stakeTxHash || lastVoteTxHash;

  const preflightXlmOk = Boolean(
    preflight &&
      preflight.exists &&
      BigInt(preflight.xlmSpendableStroops || "0") >=
        BigInt(preflight.requiredXlmStroops || "1000000")
  );

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav
          aria-label="Đường dẫn điều hướng"
          className="flex flex-wrap items-center gap-1.5 text-xs text-vpay-muted"
        >
          <Link href={VPAY_ROUTES.APP_JURY} className="hover:text-vpay-ink">
            {TERMS.JURY}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="font-mono-tabular font-semibold text-vpay-ink">
            Hồ sơ #{caseId.slice(0, 8)}
          </span>
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="min-h-9" asChild>
            <Link href={VPAY_ROUTES.APP_JURY}>
              <ArrowLeft className="h-3.5 w-3.5" />
              Bảng tin Hội đồng
            </Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9"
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
          <AlertDescription className="mt-1 space-y-2 text-xs">
            <p>
              Lựa chọn của bạn đã được niêm phong ẩn danh trên hợp đồng (không
              cược tiền) và sẽ được mở kiểm phiếu tự động sau khi kết thúc thời
              hạn 3 ngày.
            </p>
            {effectiveVoteTxHash && (
              <StellarTxBadge
                hash={effectiveVoteTxHash}
                label="Tx xác nhận hợp đồng"
              />
            )}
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
                  ? "Đã hết hạn bỏ phiếu 3 ngày"
                  : `Thời hạn bỏ phiếu: ${votingCountdown.label}`}
              </Badge>
            )}
          </div>

          <CardTitle className="mt-2 text-xl">{activeTitle}</CardTitle>
          <CardDescription>{statusMeta.description}</CardDescription>
        </CardHeader>

        {/* 4-Stage Progress Tracker (Strictly hides vote counts while voting!) */}
        {caseStatus && (
          <CardContent className="border-t border-border/70 bg-surface-low/40 pt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-vpay-ink">
                Tiến trình Bỏ phiếu Trọng tài (Không giới hạn • 3 ngày)
              </span>
              <div className="flex flex-wrap items-center gap-3 text-vpay-muted">
                <span className="inline-flex items-center gap-1 font-medium text-vpay-emerald-deep">
                  <EyeOff className="h-3.5 w-3.5 text-vpay-emerald" />
                  {effectiveStatus === "Resolved"
                    ? `Đã chốt kết quả (${caseStatus.buyerVotes ?? 0} - ${caseStatus.sellerVotes ?? 0})`
                    : "Số lượng phiếu bầu được ẩn hoàn toàn trong lúc vote"}
                </span>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-4">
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
                  : Math.max(20, ((statusMeta.stepIndex + 0.5) / 4) * 100)
              }
              className="mt-3 h-2"
            />
          </CardContent>
        )}
      </Card>

      {/* Final Verdict Result Card (Only shown once Resolved after 3-day voting ends) */}
      {effectiveStatus === "Resolved" &&
        (caseStatus?.winnerSide || courtroom?.revealedOutcome) && (
          <Card className="border-2 border-vpay-emerald/40 bg-vpay-emerald/5 shadow-card">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="emerald">
                  <Scale className="h-3.5 w-3.5" />
                  Phán quyết chính thức của Hội đồng Trọng tài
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
                Kết quả kiểm phiếu sau 3 ngày:{" "}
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
              <Alert
                variant={
                  caseStatus?.settlementStatus === "APPLIED" ? "info" : "warning"
                }
              >
                <Scale className="h-4 w-4" />
                <AlertTitle>
                  {caseStatus?.settlementStatus === "APPLIED"
                    ? `${TERMS.ARBITRATOR} đã ký xác nhận phán quyết cuối cùng`
                    : `Chờ ${TERMS.ARBITRATOR} ký xác nhận cuối cùng trên Stellar`}
                </AlertTitle>
                <AlertDescription className="text-xs">
                  {caseStatus?.settlementStatus === "APPLIED"
                    ? `Sau khi cộng đồng trọng tài bỏ phiếu trên hợp đồng, lệnh phân bổ cuối cùng đã được áp dụng lên giao dịch.`
                    : `Sau khi cộng đồng hoàn tất bỏ phiếu, ${TERMS.ARBITRATOR} kiểm tra và ký xác nhận lệnh phân bổ cuối cùng lên hợp đồng ký quỹ Stellar.`}
                </AlertDescription>
              </Alert>

              {caseStatus?.settlementAction === "RELEASE_TO_SELLER" && (
                <Alert variant="emerald">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertTitle>Kết luận: Giải ngân cho Người bán</AlertTitle>
                  <AlertDescription className="mt-1 text-xs">
                    Hội đồng Trọng tài đã kết luận phần thắng thuộc về Người bán.
                  </AlertDescription>
                </Alert>
              )}

              {caseStatus?.settlementAction === "PENDING_RETURN" && (
                <Alert variant="warning">
                  <RotateCcw className="h-4 w-4" />
                  <AlertTitle>Kết luận: Người mua gửi trả hàng để hoàn tiền</AlertTitle>
                  <AlertDescription className="mt-1 text-xs">
                    Hội đồng kết luận Người mua thắng. Giao dịch chuyển sang giai
                    đoạn hoàn trả hàng hóa.
                  </AlertDescription>
                </Alert>
              )}

              {caseStatus?.settlementAction === "REFUND_TO_BUYER" && (
                <Alert variant="emerald">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertTitle>Kết luận: Hoàn tiền cho Người mua</AlertTitle>
                  <AlertDescription className="mt-1 text-xs">
                    Hội đồng đã xác nhận hoàn trả toàn bộ khoản ký quỹ về cho
                    Người mua.
                  </AlertDescription>
                </Alert>
              )}

              {courtroom?.revealedOutcome && (
                <div className="space-y-3 rounded-xl border border-vpay-emerald/30 bg-surface-lowest p-4 text-xs">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <div className="text-vpay-muted">Phiếu bầu của bạn</div>
                      <div className="mt-0.5 font-semibold text-vpay-ink">
                        {courtroom.revealedOutcome.myChoice
                          ? getSideLabel(courtroom.revealedOutcome.myChoice)
                          : "Bạn chưa bỏ phiếu hồ sơ này"}
                      </div>
                    </div>
                    <div>
                      <div className="text-vpay-muted">Cơ chế cược</div>
                      <div className="mt-0.5 font-semibold text-vpay-ink">
                        0 USDC (Không cược tiền)
                      </div>
                    </div>
                    <div>
                      <div className="text-vpay-muted">Ví đã ký hợp đồng</div>
                      <div className="mt-0.5 font-mono-tabular font-semibold text-vpay-ink">
                        {courtroom.voteWalletAddress
                          ? truncateMiddle(courtroom.voteWalletAddress, 6, 4)
                          : "—"}
                      </div>
                    </div>
                  </div>

                  {effectiveVoteTxHash && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-2.5">
                      <StellarTxBadge
                        hash={effectiveVoteTxHash}
                        label="Tx ký xác nhận hợp đồng"
                      />
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        )}

      {/* OPEN ARBITRATION COURTROOM (Visible to anyone EXCEPT Buyer and Seller) */}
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

          {/* Right: Contract-Signed Blind Vote Panel */}
          <div className="space-y-4 lg:col-span-5">
            <Card className="border-2 border-primary/20 shadow-elevated">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Gavel className="h-4 w-4 text-vpay-emerald" />
                  Bỏ phiếu Ký xác nhận Hợp đồng
                </CardTitle>
                <CardDescription className="text-xs">
                  Không giới hạn trọng tài • Không cược tiền (0 USDC) • Số lượng
                  vote được ẩn hoàn toàn trong suốt 3 ngày bỏ phiếu.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface-low/60 p-3 text-xs">
                  <div>
                    <div className="text-vpay-muted">Cược khi bỏ phiếu</div>
                    <div className="mt-0.5 font-mono-tabular font-bold text-vpay-emerald">
                      0 USDC (Miễn cược)
                    </div>
                  </div>
                  <div>
                    <div className="text-vpay-muted">Hiển thị số lượng vote</div>
                    <div className="mt-0.5 flex items-center gap-1 font-semibold text-vpay-ink">
                      <EyeOff className="h-3.5 w-3.5 text-vpay-emerald" />
                      Đang ẩn (3 ngày)
                    </div>
                  </div>
                </div>

                {courtroom.myCommit ? (
                  <div className="space-y-3 rounded-xl border border-vpay-emerald/35 bg-vpay-emerald/5 p-4">
                    <div className="flex items-center gap-2 text-sm font-bold text-vpay-emerald-deep">
                      <Lock className="h-4 w-4 text-vpay-emerald" />
                      Bạn đã ký xác nhận phiếu bầu on-chain
                    </div>
                    <p className="text-xs leading-relaxed text-vpay-muted">
                      Hệ thống đã ghi nhận chữ ký xác nhận hợp đồng lúc{" "}
                      <strong>
                        {formatUnixTimestampVi(courtroom.myCommit.committedAt)}
                      </strong>
                      . Tổng số phiếu và tỷ số của hai bên được giữ kín hoàn
                      toàn cho đến khi hết hạn 3 ngày.
                    </p>
                    {courtroom.voteWalletAddress && (
                      <div className="text-[11px] text-vpay-muted">
                        Ví đã ký:{" "}
                        <code className="font-mono-tabular font-semibold text-vpay-ink">
                          {truncateMiddle(courtroom.voteWalletAddress, 8, 6)}
                        </code>
                      </div>
                    )}
                    <div className="rounded-lg border border-vpay-emerald/20 bg-surface-lowest px-3 py-2 text-[11px] text-vpay-muted">
                      Mã biên nhận niêm phong:{" "}
                      <span className="font-mono-tabular font-semibold text-vpay-ink">
                        VPAY-SEAL-{courtroom.myCommit.commitmentHash.slice(0, 10).toUpperCase()}
                      </span>
                    </div>
                    {effectiveVoteTxHash && (
                      <StellarTxBadge
                        hash={effectiveVoteTxHash}
                        label="Tx xác nhận hợp đồng"
                        className="w-full justify-between"
                      />
                    )}
                  </div>
                ) : effectiveStatus === "Resolved" ? (
                  <Alert>
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertTitle>Phiên bỏ phiếu đã đóng</AlertTitle>
                    <AlertDescription className="text-xs">
                      Hồ sơ đã hoàn tất kiểm phiếu sau thời hạn 3 ngày.
                    </AlertDescription>
                  </Alert>
                ) : (
                  <div className="space-y-3">
                    <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                      Bước 1: Chọn phán quyết của bạn
                    </div>

                    <div
                      role="radiogroup"
                      aria-label="Chọn phán quyết của bạn"
                      className="space-y-3"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={selectedChoice === "BUYER"}
                        disabled={!canCastVote}
                        onClick={() => setSelectedChoice("BUYER")}
                        className={cn(
                          "flex w-full items-start gap-3 rounded-xl border-2 p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
                            sang quy trình trả hàng / {TERMS.REFUND.toLowerCase()} ký quỹ.
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        role="radio"
                        aria-checked={selectedChoice === "SELLER"}
                        disabled={!canCastVote}
                        onClick={() => setSelectedChoice("SELLER")}
                        className={cn(
                          "flex w-full items-start gap-3 rounded-xl border-2 p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
                            ký quỹ sẽ được {TERMS.RELEASE.toLowerCase()} cho Người bán.
                          </p>
                        </div>
                      </button>
                    </div>

                    {votingCountdown.expired && (
                      <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="text-xs">
                          Đã quá thời hạn bỏ phiếu 3 ngày cho hồ sơ này.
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
                      Tiếp tục: Ký hợp đồng bỏ phiếu
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-4 w-4 text-vpay-emerald" />
              Hồ sơ đang được cộng đồng xem xét
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-vpay-muted">
            <p>
              Số lượng phiếu bầu được ẩn hoàn toàn trong suốt 3 ngày bỏ phiếu.
            </p>
            {activeDealId && (
              <Button variant="outline" size="sm" className="min-h-9" asChild>
                <Link href={VPAY_ROUTES.APP_DISPUTE_DETAIL(activeDealId)}>
                  Quay lại hồ sơ tranh chấp gốc
                </Link>
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Step 2: Confirmation Modal for Contract-Signed Vote (Zero Stake) */}
      <Dialog
        open={confirmModalOpen}
        onOpenChange={(open) => {
          if (!open && submittingVote) return;
          setConfirmModalOpen(open);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-vpay-emerald" />
              Bước 2: Ký xác nhận hợp đồng bỏ phiếu
            </DialogTitle>
            <DialogDescription>
              Bạn sẽ ký giao dịch trên {TERMS.VARIAL_WALLET} để ghi nhận phiếu bầu
              ẩn danh lên hợp đồng Soroban (<strong>không cược tiền — 0 USDC</strong>).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/5 p-4">
              <div className="text-xs text-vpay-muted">Lựa chọn phán quyết</div>
              <div className="mt-1 text-lg font-bold text-vpay-emerald-deep">
                {getSideLabel(selectedChoice)}
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-vpay-emerald/20 pt-2 text-xs">
                <span className="text-vpay-muted">Tiền cược yêu cầu:</span>
                <span className="font-mono-tabular font-bold text-vpay-emerald">
                  0 USDC (Không cược tiền)
                </span>
              </div>
            </div>

            {/* Linked Stellar Wallet Selector / Display */}
            <div className="space-y-2 rounded-xl border border-border bg-surface-low/50 p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-vpay-ink">
                  <Wallet className="h-3.5 w-3.5 text-vpay-emerald" />
                  Ví Stellar ký xác nhận hợp đồng
                </span>
                {activeWallet && (
                  <button
                    type="button"
                    disabled={preflightLoading}
                    onClick={() => void runPreflight(activeWallet)}
                    className="inline-flex min-h-9 items-center gap-1 rounded px-2 font-semibold text-vpay-emerald hover:underline disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${preflightLoading ? "animate-spin" : ""}`}
                    />
                    Kiểm tra lại
                  </button>
                )}
              </div>

              {linkedWallets.length === 0 ? (
                <div className="space-y-2 pt-1">
                  <p className="text-vpay-muted">
                    Tài khoản chưa liên kết ví Stellar. Hãy kết nối Varial để ký
                    xác nhận phiếu bầu lên hợp đồng.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="accent"
                    className="min-h-9"
                    disabled={connectingWallet}
                    onClick={() => void handleConnectWallet()}
                  >
                    {connectingWallet ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5" />
                    )}
                    Liên kết ví Varial
                  </Button>
                </div>
              ) : linkedWallets.length > 1 ? (
                <div className="space-y-1">
                  <Label htmlFor="vote-wallet-select" className="text-xs">
                    Chọn ví ký hợp đồng
                  </Label>
                  <Select
                    value={activeWallet}
                    onValueChange={(val) => setSelectedWallet(val)}
                  >
                    <SelectTrigger
                      id="vote-wallet-select"
                      className="min-h-9 font-mono-tabular text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {linkedWallets.map((addr) => (
                        <SelectItem
                          key={addr}
                          value={addr}
                          className="font-mono-tabular text-xs"
                        >
                          {truncateMiddle(addr, 8, 6)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-lg border border-border bg-surface-lowest px-3 py-2">
                  <span className="text-vpay-muted">Ví đang chọn</span>
                  <code className="font-mono-tabular font-semibold text-vpay-ink">
                    {truncateMiddle(activeWallet, 8, 6)}
                  </code>
                </div>
              )}

              {preflightLoading && !preflight && (
                <div className="flex items-center gap-2 pt-1 text-vpay-muted">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Đang kiểm tra trạng thái ví và phí mạng Soroban...
                </div>
              )}

              {preflight && (
                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-lowest px-3 py-2">
                    <div className="flex items-center gap-2">
                      {preflightXlmOk ? (
                        <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                      ) : (
                        <XCircle className="h-4 w-4 text-vpay-danger" />
                      )}
                      <div>
                        <div className="font-semibold text-vpay-ink">
                          XLM phí mạng Soroban
                        </div>
                        <div className="font-mono-tabular text-[11px] text-vpay-muted">
                          {preflight.exists
                            ? `Khả dụng: ${formatAssetFromBaseUnits(preflight.xlmSpendableStroops, "XLM", { showUnit: true })}`
                            : "Ví chưa được kích hoạt trên Stellar Testnet"}
                        </div>
                      </div>
                    </div>
                    {!preflightXlmOk && activeWallet && (
                      <a
                        href={`https://friendbot.stellar.org/?addr=${encodeURIComponent(activeWallet)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-vpay-emerald hover:underline"
                      >
                        Friendbot XLM
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              )}

              {preflightError && (
                <Alert variant="destructive" className="py-2">
                  <AlertDescription className="text-xs">
                    {preflightError}
                  </AlertDescription>
                </Alert>
              )}

              {preflight && !preflight.ok && preflight.message && (
                <Alert variant="warning" className="py-2">
                  <AlertDescription className="text-xs">
                    {preflight.message}
                  </AlertDescription>
                </Alert>
              )}
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border p-3 text-xs leading-relaxed text-vpay-muted hover:bg-surface-low/50">
              <Checkbox
                checked={confirmAckChecked}
                onCheckedChange={(v) => setConfirmAckChecked(Boolean(v))}
                className="mt-0.5"
              />
              <span>
                Tôi xác nhận đã xem xét công tâm toàn bộ điều khoản và chứng cứ
                ẩn danh, đồng ý ký {TERMS.VARIAL_WALLET} xác nhận phiếu bầu lên
                hợp đồng {TERMS.JURY} (0 USDC cược).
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
              disabled={
                !confirmAckChecked ||
                submittingVote ||
                !activeWallet ||
                preflightLoading ||
                !preflight?.ok
              }
              onClick={() => void handleConfirmSealedVote()}
            >
              {submittingVote ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              Ký {TERMS.VARIAL_WALLET} xác nhận bỏ phiếu
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
