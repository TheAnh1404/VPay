"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  Gavel,
  Link2,
  Lock,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Scale,
  SendToBack,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
  XCircle,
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
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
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
  DEFAULT_JURY_STAKE_MINOR,
  computeVoteCommitmentHash,
  formatUsdcMinor,
  generateVoteSalt,
  getAssignmentStatusMeta,
  getClaimStatusMeta,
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
  const session = useSession();
  const { pushToast } = useToast();
  const [courtroom, setCourtroom] = useState<JuryCourtroomDTO | null>(null);
  const [caseStatus, setCaseStatus] = useState<JuryCaseStatusDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<number | null>(null);
  const [nowUnix, setNowUnix] = useState(() => Math.floor(Date.now() / 1000));

  // Blind vote & on-chain stake state
  const [selectedChoice, setSelectedChoice] = useState<JurySide | null>(null);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [confirmAckChecked, setConfirmAckChecked] = useState(false);
  const [submittingVote, setSubmittingVote] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [sealedToast, setSealedToast] = useState<string | null>(null);
  const [lastStakeTxHash, setLastStakeTxHash] = useState<string | null>(null);

  // Wallet & preflight state
  const [selectedWallet, setSelectedWallet] = useState<string>("");
  const [preflight, setPreflight] = useState<JuryVotePreflightDTO | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [connectingWallet, setConnectingWallet] = useState(false);
  const [enablingTrustline, setEnablingTrustline] = useState(false);

  // Claim reward state
  const [claimDialogOpen, setClaimDialogOpen] = useState(false);
  const [claimTargetWallet, setClaimTargetWallet] = useState<string>("");
  const [claimingReward, setClaimingReward] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [lastClaimTxHash, setLastClaimTxHash] = useState<string | null>(null);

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
          setErrorCode(403);
          setError(`Bạn không có quyền truy cập hồ sơ ${TERMS.JURY} này.`);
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
            "Không thể kiểm tra điều kiện ví Stellar trước khi bỏ phiếu."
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

  const handleEnableTrustline = async () => {
    const targetWallet = preflight?.walletAddress || activeWallet;
    if (!targetWallet) return;
    setVoteError(null);
    setEnablingTrustline(true);
    try {
      await escrowService.enableUsdcTrustline(
        targetWallet,
        preflight?.usdcIssuer || undefined
      );
      await new Promise((r) => setTimeout(r, 1500));
      await runPreflight(targetWallet);
    } catch (err) {
      setVoteError(
        getJuryErrorMessage(err, "Không thể kích hoạt trustline USDC.")
      );
    } finally {
      setEnablingTrustline(false);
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

      if (res.stakeTxHash || res.hash) {
        setLastStakeTxHash(res.stakeTxHash || res.hash || null);
      }
      setConfirmModalOpen(false);
      const formattedStake = formatUsdcMinor(preflightStakeMinor);
      setSealedToast(`Phiếu bầu & cược ${formattedStake} đã được niêm phong on-chain`);
      pushToast({
        tone: "emerald",
        title: "Đã niêm phong phiếu bầu",
        description: `Đã cược ${formattedStake} và gửi cam kết phiếu bầu kín.`,
      });
      await loadData();
    } catch (err) {
      setVoteError(
        getJuryErrorMessage(
          err,
          `Không thể ký ${TERMS.VARIAL_WALLET} hoặc gửi giao dịch cược ${formatUsdcMinor(preflightStakeMinor)}. Vui lòng thử lại.`
        )
      );
    } finally {
      setSubmittingVote(false);
    }
  };

  const openClaimDialog = () => {
    setClaimError(null);
    const defaultWallet =
      courtroom?.voteWalletAddress && linkedWallets.includes(courtroom.voteWalletAddress)
        ? courtroom.voteWalletAddress
        : activeWallet || courtroom?.voteWalletAddress || "";
    setClaimTargetWallet(defaultWallet);
    setClaimDialogOpen(true);
  };

  const handleConfirmClaimReward = async () => {
    if (!courtroom) return;
    setClaimError(null);
    setClaimingReward(true);
    try {
      let targetWallet = claimTargetWallet || courtroom.voteWalletAddress || activeWallet;
      if (!targetWallet) {
        targetWallet = await session.connect();
        setClaimTargetWallet(targetWallet);
      }
      const res = await escrowService.jury.claimReward(
        courtroom.caseId,
        targetWallet
      );
      if (res.claimTxHash || res.hash) {
        setLastClaimTxHash(res.claimTxHash || res.hash || null);
      }
      setClaimDialogOpen(false);
      pushToast({
        tone: "emerald",
        title: `Đã ${TERMS.CLAIM.toLowerCase()} về ví`,
        description: `Đã chuyển ${formatUsdcMinor(claimableMinorBig)} về ví ${truncateMiddle(targetWallet, 6, 4)}.`,
      });
      await loadData();
    } catch (err) {
      setClaimError(
        getJuryErrorMessage(
          err,
          `Không thể ký ${TERMS.CLAIM.toLowerCase()} USDC về ví. Vui lòng kiểm tra ${TERMS.VARIAL_WALLET}.`
        )
      );
    } finally {
      setClaimingReward(false);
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

  const stakeMinorStr =
    courtroom?.stakeMinor && courtroom.stakeMinor !== "0"
      ? courtroom.stakeMinor
      : courtroom?.myStakeLockedMinor && courtroom.myStakeLockedMinor !== "0"
        ? courtroom.myStakeLockedMinor
        : DEFAULT_JURY_STAKE_MINOR;
  const effectiveStakeTxHash = courtroom?.stakeTxHash || lastStakeTxHash;
  const effectiveClaimTxHash = courtroom?.claimTxHash || lastClaimTxHash;
  const claimStatus =
    courtroom?.claimStatus ??
    (effectiveClaimTxHash
      ? "CLAIMED"
      : BigInt(courtroom?.revealedOutcome?.mySlashedMinor || "0") > 0n
        ? "SLASHED"
        : "NONE");
  const claimableMinorBig = BigInt(courtroom?.claimableMinor || "0");
  const stakeBaseBig = BigInt(stakeMinorStr || DEFAULT_JURY_STAKE_MINOR);
  const rewardShareBig =
    claimableMinorBig > stakeBaseBig
      ? claimableMinorBig - stakeBaseBig
      : BigInt(courtroom?.revealedOutcome?.myRewardMinor || "0");

  const preflightStakeMinor =
    preflight?.stakeMinor ||
    preflight?.fixedStakeMinor ||
    preflight?.requiredStakeMinor ||
    DEFAULT_JURY_STAKE_MINOR;
  const preflightTrustlineOk = Boolean(
    preflight?.hasTrustline && preflight?.trustlineAuthorized
  );
  const preflightUsdcOk = Boolean(
    preflight &&
      BigInt(preflight.usdcSpendableMinor || "0") >=
        BigInt(preflightStakeMinor || DEFAULT_JURY_STAKE_MINOR)
  );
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
              Lựa chọn của bạn đã được mã hóa niêm phong cùng{" "}
              <strong>{formatUsdcMinor(stakeMinorStr)}</strong> cược on-chain và
              sẽ chỉ được mở cùng lúc khi đủ 9 phiếu hoặc đến hạn tổng hợp.
            </p>
            {effectiveStakeTxHash && (
              <StellarTxBadge
                hash={effectiveStakeTxHash}
                label={`Tx cược ${formatUsdcMinor(stakeMinorStr)}`}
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
              {/* Authority clarification: Jury votes, Arbitrator still signs final on-chain decision */}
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
                    ? `Sau khi ${TERMS.JURY} bỏ phiếu, ${TERMS.ARBITRATOR} đã ký xác nhận lệnh phân bổ cuối cùng lên sổ cái Stellar.`
                    : `Sau khi ${TERMS.JURY} hoàn tất bỏ phiếu, ${TERMS.ARBITRATOR} vẫn là người kiểm tra và ký xác nhận phán quyết cuối cùng trên Stellar trước khi giao dịch chuyển tiền hoặc hoàn hàng được thực thi.`}
                </AlertDescription>
              </Alert>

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
                      <Button size="sm" variant="outline" className="min-h-9" asChild>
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
                    Bước tiếp theo: Người mua gửi trả hàng
                  </AlertTitle>
                  <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>
                      Hội đồng kết luận Người mua thắng. Giao dịch đã chuyển sang
                      giai đoạn chờ trả hàng: Người mua vui lòng khai báo vận đơn
                      hoàn trả để hoàn tất hoàn tiền ký quỹ.
                    </span>
                    {activeDealId && (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="accent" className="min-h-9" asChild>
                          <Link
                            href={VPAY_ROUTES.APP_DISPUTE_RETURN_SUBMIT(
                              activeDealId
                            )}
                          >
                            <SendToBack className="h-3.5 w-3.5" />
                            Khai vận đơn hoàn trả
                          </Link>
                        </Button>
                        <Button size="sm" variant="outline" className="min-h-9" asChild>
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
                      <Button size="sm" variant="outline" className="min-h-9" asChild>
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
                <div className="space-y-3 rounded-xl border border-vpay-emerald/30 bg-surface-lowest p-4 text-xs">
                  <div className="grid gap-3 sm:grid-cols-4">
                    <div>
                      <div className="text-vpay-muted">Phiếu bầu của bạn</div>
                      <div className="mt-0.5 font-semibold text-vpay-ink">
                        {getSideLabel(courtroom.revealedOutcome.myChoice)}
                      </div>
                    </div>
                    <div>
                      <div className="text-vpay-muted">Tiền cược on-chain</div>
                      <div className="mt-0.5 font-mono-tabular font-semibold text-vpay-ink">
                        {formatUsdcMinor(stakeMinorStr)}
                      </div>
                    </div>
                    <div>
                      <div className="text-vpay-muted">Thưởng chia từ quỹ</div>
                      <div
                        className={cn(
                          "mt-0.5 font-mono-tabular font-bold",
                          rewardShareBig > 0n
                            ? "text-vpay-emerald"
                            : "text-vpay-ink"
                        )}
                      >
                        {rewardShareBig > 0n
                          ? `+${formatUsdcMinor(rewardShareBig)}`
                          : formatUsdcMinor(0)}
                      </div>
                      {rewardShareBig === 0n && (
                        <div className="mt-0.5 text-[11px] text-vpay-muted">
                          Không có thưởng thêm (đồng thuận / không có quỹ phí)
                        </div>
                      )}
                    </div>
                    <div>
                      <div className="text-vpay-muted">Trạng thái nhận thưởng</div>
                      <div className="mt-1 flex items-center gap-2">
                        <Badge variant={getClaimStatusMeta(claimStatus).variant}>
                          {getClaimStatusMeta(claimStatus).label}
                        </Badge>
                      </div>
                    </div>
                  </div>

                  {effectiveStakeTxHash && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-2.5">
                      <StellarTxBadge
                        hash={effectiveStakeTxHash}
                        label={`Tx cược ${formatUsdcMinor(stakeMinorStr)}`}
                      />
                      {effectiveClaimTxHash && claimStatus === "CLAIMED" && (
                        <StellarTxBadge hash={effectiveClaimTxHash} label="Tx nhận thưởng" />
                      )}
                    </div>
                  )}

                  {claimStatus === "CLAIMABLE" && claimableMinorBig > 0n && (
                    <div className="flex flex-col justify-between gap-3 rounded-xl border border-vpay-emerald/40 bg-vpay-emerald/10 p-3.5 sm:flex-row sm:items-center">
                      <div className="space-y-1">
                        <div className="text-sm font-bold text-vpay-emerald-deep">
                          Khoản tiền sẵn sàng rút về ví Stellar
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-vpay-ink">
                          <span>
                            Gốc cược:{" "}
                            <strong className="font-mono-tabular">
                              {formatUsdcMinor(stakeBaseBig)}
                            </strong>
                          </span>
                          <span>+</span>
                          <span>
                            Thưởng chia từ quỹ:{" "}
                            <strong
                              className={cn(
                                "font-mono-tabular",
                                rewardShareBig > 0n
                                  ? "text-vpay-emerald"
                                  : "text-vpay-ink"
                              )}
                            >
                              {rewardShareBig > 0n
                                ? `+${formatUsdcMinor(rewardShareBig)}`
                                : formatUsdcMinor(0)}
                            </strong>
                          </span>
                          <span>=</span>
                          <span className="font-mono-tabular font-bold text-vpay-emerald-deep">
                            {formatUsdcMinor(claimableMinorBig)}
                          </span>
                        </div>
                        {(courtroom.voteWalletAddress || activeWallet) && (
                          <div className="text-[11px] text-vpay-muted">
                            Ví đã cược:{" "}
                            <code className="font-mono-tabular font-semibold text-vpay-ink">
                              {truncateMiddle(
                                courtroom.voteWalletAddress || activeWallet,
                                8,
                                6
                              )}
                            </code>
                          </div>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="accent"
                        disabled={claimingReward}
                        onClick={openClaimDialog}
                      >
                        {claimingReward ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Wallet className="h-4 w-4" />
                        )}
                        {TERMS.CLAIM} ({formatUsdcMinor(claimableMinorBig)})
                      </Button>
                    </div>
                  )}

                  {claimStatus === "CLAIMED" && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-vpay-emerald/35 bg-vpay-emerald/5 px-3.5 py-2.5">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-vpay-emerald-deep">
                        <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                        Đã nhận về ví ({formatUsdcMinor(claimableMinorBig > 0n ? claimableMinorBig : stakeBaseBig + rewardShareBig)})
                      </span>
                      {effectiveClaimTxHash && (
                        <StellarTxBadge
                          hash={effectiveClaimTxHash}
                          label="Tx nhận thưởng"
                        />
                      )}
                    </div>
                  )}

                  {claimStatus === "SLASHED" && (
                    <div className="rounded-lg border border-vpay-danger/30 bg-vpay-danger/5 px-3 py-2 text-vpay-danger">
                      Khoản cược {formatUsdcMinor(courtroom.revealedOutcome.mySlashedMinor || stakeBaseBig)} đã được phân bổ vào quỹ thưởng cho nhóm thẩm phán bỏ phiếu theo đa số.
                    </div>
                  )}

                  {claimError && (
                    <Alert variant="destructive">
                      <AlertDescription className="text-xs">{claimError}</AlertDescription>
                    </Alert>
                  )}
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
                    <div className="text-vpay-muted">
                      {courtroom.myCommit ? "Đã cược on-chain" : "Cược khi bỏ phiếu"}
                    </div>
                    <div className="mt-0.5 font-mono-tabular font-bold text-vpay-ink">
                      {formatUsdcMinor(stakeMinorStr)}
                    </div>
                  </div>
                  <div>
                    <div className="text-vpay-muted">Thù lao dự kiến</div>
                    {BigInt(courtroom.estimatedBaseRewardMinor || "0") > 0n ? (
                      <div className="mt-0.5 font-mono-tabular font-bold text-vpay-emerald">
                        +{formatUsdcMinor(courtroom.estimatedBaseRewardMinor)}
                      </div>
                    ) : (
                      <div className="mt-0.5 font-mono-tabular font-semibold text-vpay-ink">
                        {formatUsdcMinor(0)}
                        <span className="block font-sans text-[11px] font-normal text-vpay-muted">
                          Phụ thuộc quỹ phạt/phí (0 nếu đồng thuận 9-0)
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Case 1: Already committed blind vote */}
                {courtroom.myCommit ? (
                  <div className="space-y-3 rounded-xl border border-vpay-emerald/35 bg-vpay-emerald/5 p-4">
                    <div className="flex items-center gap-2 text-sm font-bold text-vpay-emerald-deep">
                      <Lock className="h-4 w-4 text-vpay-emerald" />
                      Phiếu bầu &amp; cược {formatUsdcMinor(stakeMinorStr)} đã niêm phong
                    </div>
                    <p className="text-xs leading-relaxed text-vpay-muted">
                      Hệ thống đã ghi nhận phiếu bầu niêm phong on-chain lúc{" "}
                      <strong>
                        {formatUnixTimestampVi(courtroom.myCommit.committedAt)}
                      </strong>
                      . Sau khi đủ 9 phiếu và chốt kết quả, {TERMS.ARBITRATOR} sẽ
                      ký xác nhận phán quyết cuối cùng trên Stellar.
                    </p>
                    {courtroom.voteWalletAddress && (
                      <div className="text-[11px] text-vpay-muted">
                        Ví cược:{" "}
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
                    {effectiveStakeTxHash && (
                      <StellarTxBadge
                        hash={effectiveStakeTxHash}
                        label={`Tx cược ${formatUsdcMinor(stakeMinorStr)}`}
                        className="w-full justify-between"
                      />
                    )}
                  </div>
                ) : isWaitingForAllNine ? (
                  <Alert variant="warning">
                    <Clock className="h-4 w-4" />
                    <AlertTitle>Đang chờ đủ 9 thẩm phán vào phiên</AlertTitle>
                    <AlertDescription className="text-xs">
                      Bạn đã nhận án xét xử thành công. Ngay khi đủ 9 vị trí chấp
                      nhận, nút chọn phán quyết &amp; cược{" "}
                      {formatUsdcMinor(stakeMinorStr)} sẽ mở tự động.
                    </AlertDescription>
                  </Alert>
                ) : effectiveStatus === "Resolved" ? (
                  <Alert>
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertTitle>Phiên xử án đã đóng</AlertTitle>
                    <AlertDescription className="text-xs">
                      Vụ án đã hoàn tất tổng hợp phiếu bầu của {TERMS.JURY}.{" "}
                      {TERMS.ARBITRATOR} sẽ ký xác nhận phán quyết cuối cùng trên Stellar.
                    </AlertDescription>
                  </Alert>
                ) : (
                  /* Case 2: Active Blind Vote Selection */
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
                <Button variant="outline" size="sm" className="mt-2 min-h-9 w-full" asChild>
                  <Link href={VPAY_ROUTES.APP_DISPUTE_DETAIL(activeDealId)}>
                    Quay lại hồ sơ tranh chấp gốc
                  </Link>
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Step 2: 2-Step Confirmation Modal for Blind Vote + On-chain Stake */}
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
              Bước 2: Xác nhận phán quyết &amp; Cược{" "}
              {formatUsdcMinor(preflightStakeMinor)}
            </DialogTitle>
            <DialogDescription>
              Bạn sẽ ký giao dịch trên {TERMS.VARIAL_WALLET} để chuyển cố định{" "}
              <strong>{formatUsdcMinor(preflightStakeMinor)}</strong> cùng mã cam
              kết ẩn danh vào hợp đồng {TERMS.JURY}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/5 p-4">
              <div className="text-xs text-vpay-muted">Lựa chọn phán quyết</div>
              <div className="mt-1 text-lg font-bold text-vpay-emerald-deep">
                {getSideLabel(selectedChoice)}
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-vpay-emerald/20 pt-2 text-xs">
                <span className="text-vpay-muted">Mức cược cố định on-chain:</span>
                <span className="font-mono-tabular font-bold text-vpay-ink">
                  {formatUsdcMinor(preflightStakeMinor)}
                </span>
              </div>
            </div>

            {/* Linked Stellar Wallet Selector / Display */}
            <div className="space-y-2 rounded-xl border border-border bg-surface-low/50 p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-vpay-ink">
                  <Wallet className="h-3.5 w-3.5 text-vpay-emerald" />
                  Ví Stellar thanh toán cược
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
                    cược {formatUsdcMinor(preflightStakeMinor)}.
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
                    Chọn ví cược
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

              {/* Preflight Readiness Checks */}
              {preflightLoading && !preflight && (
                <div className="flex items-center gap-2 pt-1 text-vpay-muted">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Đang kiểm tra số dư USDC, trustline và XLM trên Stellar...
                </div>
              )}

              {preflight && (
                <div className="space-y-2 pt-1">
                  {/* Trustline USDC */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-lowest px-3 py-2">
                    <div className="flex items-center gap-2">
                      {preflightTrustlineOk ? (
                        <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                      ) : (
                        <XCircle className="h-4 w-4 text-vpay-danger" />
                      )}
                      <div>
                        <div className="font-semibold text-vpay-ink">
                          Trustline USDC
                        </div>
                        <div className="text-[11px] text-vpay-muted">
                          {preflightTrustlineOk
                            ? "Đã kích hoạt & sẵn sàng giao dịch USDC"
                            : "Ví chưa bật trustline USDC"}
                        </div>
                      </div>
                    </div>
                    {!preflightTrustlineOk && preflight.exists && activeWallet && (
                      <Button
                        type="button"
                        size="sm"
                        variant="accent"
                        className="min-h-9 px-2.5 text-xs"
                        disabled={enablingTrustline}
                        onClick={() => void handleEnableTrustline()}
                      >
                        {enablingTrustline ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          "Kích hoạt Trustline USDC"
                        )}
                      </Button>
                    )}
                  </div>

                  {/* USDC Balance */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-lowest px-3 py-2">
                    <div className="flex items-center gap-2">
                      {preflightUsdcOk ? (
                        <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                      ) : (
                        <XCircle className="h-4 w-4 text-vpay-danger" />
                      )}
                      <div>
                        <div className="font-semibold text-vpay-ink">
                          Số dư USDC khả dụng
                        </div>
                        <div className="font-mono-tabular text-[11px] text-vpay-muted">
                          Hiện có: {formatUsdcMinor(preflight.usdcSpendableMinor)}{" "}
                          • Cần: {formatUsdcMinor(preflightStakeMinor)}
                        </div>
                      </div>
                    </div>
                    {!preflightUsdcOk && (
                      <Link
                        href="/testnet"
                        className="inline-flex items-center gap-1 font-semibold text-vpay-emerald hover:underline"
                      >
                        Nạp Testnet
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                  </div>

                  {/* XLM Gas */}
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
                ẩn danh, đồng ý ký {TERMS.VARIAL_WALLET} chuyển{" "}
                <strong>{formatUsdcMinor(preflightStakeMinor)}</strong> vào hợp
                đồng {TERMS.JURY} cho đến khi quyết toán xong.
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
              Ký {TERMS.VARIAL_WALLET} &amp; Cược{" "}
              {formatUsdcMinor(preflightStakeMinor)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Claim Reward Confirmation Dialog (with multi-wallet selector) */}
      <ConfirmActionDialog
        open={claimDialogOpen}
        onOpenChange={(open) => {
          if (!open && !claimingReward) setClaimDialogOpen(false);
        }}
        title={`Xác nhận ${TERMS.CLAIM} về ví`}
        description="Hệ thống sẽ mở ví Varial để ký giao dịch rút gốc cược và phần thưởng hợp lệ từ hợp đồng Hội đồng Cộng đồng về ví Stellar của bạn."
        tone="financial"
        confirmLabel={`Ký ${TERMS.CLAIM} (${formatUsdcMinor(claimableMinorBig)})`}
        busy={claimingReward}
        onConfirm={handleConfirmClaimReward}
      >
        <div className="space-y-3 text-xs">
          <div className="space-y-1.5 rounded-lg border border-border bg-surface-lowest p-3">
            <div className="flex items-center justify-between">
              <span className="text-vpay-muted">Gốc cược hoàn lại:</span>
              <span className="font-mono-tabular font-semibold text-vpay-ink">
                {formatUsdcMinor(stakeBaseBig)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-vpay-muted">Thưởng chia từ quỹ:</span>
              <span
                className={cn(
                  "font-mono-tabular font-semibold",
                  rewardShareBig > 0n ? "text-vpay-emerald" : "text-vpay-ink"
                )}
              >
                {rewardShareBig > 0n
                  ? `+${formatUsdcMinor(rewardShareBig)}`
                  : formatUsdcMinor(0)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-border pt-1.5 font-bold text-vpay-ink">
              <span>Tổng nhận về ví:</span>
              <span className="font-mono-tabular text-sm text-vpay-emerald-deep">
                {formatUsdcMinor(claimableMinorBig)}
              </span>
            </div>
          </div>

          {linkedWallets.length > 1 ? (
            <div className="space-y-1.5">
              <Label htmlFor="claim-wallet-select" className="text-xs font-semibold">
                Chọn ví Stellar nhận tiền
              </Label>
              <Select
                value={claimTargetWallet || activeWallet}
                onValueChange={setClaimTargetWallet}
              >
                <SelectTrigger
                  id="claim-wallet-select"
                  className="h-9 font-mono-tabular text-xs"
                >
                  <SelectValue placeholder="Chọn ví nhận thưởng" />
                </SelectTrigger>
                <SelectContent>
                  {linkedWallets.map((addr) => (
                    <SelectItem
                      key={addr}
                      value={addr}
                      className="font-mono-tabular text-xs"
                    >
                      {truncateMiddle(addr, 10, 6)}
                      {courtroom?.voteWalletAddress === addr ? " (Ví đã cược)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (claimTargetWallet || activeWallet) ? (
            <div className="flex items-center justify-between rounded-lg border border-border bg-surface-lowest px-3 py-2">
              <span className="text-vpay-muted">Ví nhận tiền:</span>
              <code className="font-mono-tabular font-semibold text-vpay-ink">
                {truncateMiddle(claimTargetWallet || activeWallet, 8, 6)}
              </code>
            </div>
          ) : null}

          {claimError && (
            <Alert variant="destructive">
              <AlertDescription className="text-xs">{claimError}</AlertDescription>
            </Alert>
          )}
        </div>
      </ConfirmActionDialog>
    </div>
  );
}
