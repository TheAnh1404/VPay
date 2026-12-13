"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  FileSearch,
  FileText,
  Film,
  Gavel,
  Handshake,
  Image as ImageIcon,
  RefreshCw,
  Scale,
  Send,
  ShieldCheck,
  Truck,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  EvidencePreviewDialog,
  inferEvidenceKind,
} from "@/components/features/disputes/EvidencePreviewDialog";
import { useSettlementProposals } from "@/components/features/disputes/SettlementProposals";
import {
  extractDisputeNotes,
  getPartyRoleLabel,
  hasDeclinedCurrentRevision,
  isDisputePhase,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
  getLiveLabel,
} from "@/components/features/transactions/transaction-helpers";
import {
  ArbBreadcrumbs,
  CopyableId,
  FreshAuthPrompt,
  InlineReauthButton,
  SlaUrgencyChip,
  clearFreshAuthRecord,
} from "@/components/features/arb-ops/ArbSharedControls";
import { extractPendingJuryVerdict } from "@/components/features/arb-ops/arb-ops-data";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { PayoutSplitSummary } from "@/components/shared/PayoutSplitSummary";
import { SharedTransactionTimeline } from "@/components/shared/SharedTransactionTimeline";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { TechDetails } from "@/components/shared/TechDetails";
import { useWalletAccount } from "@/components/live/session";
import { errorMessage, isFreshAuthError, isNotFoundError } from "@/lib/errors";
import {
  formatDurationVi,
  formatUnixTimestampVi,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import type { NoteKind } from "@/types/vpay";

interface ArbitrationCaseViewProps {
  caseId: string;
}

type ResolverNoteKind = Exclude<NoteKind, "Response">;

const RESOLVER_NOTE_KINDS: Array<{ value: ResolverNoteKind; label: string }> = [
  { value: "AcceptAssignment", label: "Tiếp nhận thụ lý hồ sơ" },
  { value: "InternalNote", label: "Ghi chú thẩm định nội bộ" },
  { value: "EvidenceRequest", label: "Yêu cầu các bên bổ sung chứng cứ" },
  { value: "DraftDecision", label: "Lưu dự thảo kết luận" },
  { value: "DeclineAssignment", label: "Từ chối phân công hồ sơ này" },
];

const PROPOSAL_STATE_META: Record<
  string,
  { label: string; variant: "warning" | "emerald" | "destructive" | "secondary" | "outline" }
> = {
  PENDING: { label: "Chờ phản hồi", variant: "warning" },
  ACCEPTED: { label: "Hai bên đã đồng ý", variant: "emerald" },
  DECLINED: { label: "Đã từ chối", variant: "destructive" },
  WITHDRAWN: { label: "Đã rút đề xuất", variant: "secondary" },
  EXPIRED: { label: "Đã hết hạn", variant: "outline" },
};

export function ArbitrationCaseView({ caseId }: ArbitrationCaseViewProps) {
  const { pushToast } = useToast();
  const session = useWalletAccount();
  const { user } = session;
  const {
    order,
    loading,
    reconciling,
    error,
    errorStatus,
    refresh,
    reconcile,
  } = useLiveOrder(caseId, 12000);

  const [noteKind, setNoteKind] = useState<ResolverNoteKind>("AcceptAssignment");
  const [noteTarget, setNoteTarget] = useState<"buyer" | "seller">("buyer");
  const [noteDueLocal, setNoteDueLocal] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [noteSuccess, setNoteSuccess] = useState<string | null>(null);
  const [declineConfirmOpen, setDeclineConfirmOpen] = useState(false);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);

  const { result: settlementData, error: proposalError } = useSettlementProposals({
    id: caseId,
    revision: order?.revision ?? -1,
  });

  const notes = useMemo(() => (order ? extractDisputeNotes(order) : []), [order]);
  const pendingJuryVerdict = useMemo(
    () =>
      order
        ? extractPendingJuryVerdict(order, getDealPrincipalMinor(order))
        : null,
    [order]
  );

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

  const assetCode = getDealAsset(order);
  const principalMinor = getDealPrincipalMinor(order);
  const vndInfo = getDealVndInfo(order);
  const lockedVndTotal = vndInfo.mode === "locked" ? vndInfo.vndAmount : null;
  const fxRateNum =
    order.activeQuote?.fxRateNum ??
    order.indicativeFx?.fxRateNum ??
    order.indicativeFx?.vndPerUsdc ??
    null;
  const fxRateDen =
    order.activeQuote?.fxRateDen ?? order.indicativeFx?.fxRateDen ?? "1";

  const isAssignedResolver = order.assigned === user.address;
  const declined = hasDeclinedCurrentRevision(order, user.address);
  const inDecidePhase = ["Disputed", "ReturnDisputed"].includes(order.phase);
  const canPostResolverNotes = isAssignedResolver && isDisputePhase(order.phase);
  const dueUnix = order.deadline;
  const proposals = settlementData?.proposals ?? [];

  const handleReconcile = async () => {
    try {
      await reconcile();
      pushToast({
        tone: "emerald",
        title: "Đã đối soát trạng thái Stellar",
        description: "Dữ liệu hợp đồng ký quỹ vừa được làm mới.",
      });
    } catch (err) {
      pushToast({
        tone: "destructive",
        title: "Đối soát thất bại",
        description: errorMessage(err, "Chưa thể đối soát trạng thái trên chuỗi."),
      });
    }
  };

  const executePostNote = async (dueUnixVal?: number) => {
    setNoteBusy(true);
    setNoteError(null);
    setNoteSuccess(null);
    setNeedsReauth(false);
    try {
      await escrowService.postNote(order.id, {
        kind: noteKind,
        content: noteContent.trim(),
        target: noteKind === "EvidenceRequest" ? noteTarget : undefined,
        due: dueUnixVal,
      });
      const labelText = getLiveLabel(noteKind);
      setNoteContent("");
      setDeclineConfirmOpen(false);
      setNoteSuccess(`Đã lưu "${labelText}" vào hồ sơ.`);
      pushToast({
        tone: "emerald",
        title: "Đã cập nhật hồ sơ phân xử",
        description: `Đã ghi nhận "${labelText}".`,
      });
      await refresh();
    } catch (err) {
      setDeclineConfirmOpen(false);
      if (isFreshAuthError(err)) {
        clearFreshAuthRecord(user.address);
        setNeedsReauth(true);
      }
      setNoteError(errorMessage(err, "Không thể ghi chú hồ sơ."));
    } finally {
      setNoteBusy(false);
    }
  };

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setNoteError(null);
    setNoteSuccess(null);
    setNeedsReauth(false);

    const content = noteContent.trim();
    if (!content) {
      setNoteError("Vui lòng nhập nội dung ghi chú.");
      return;
    }

    let dueUnixVal: number | undefined;
    if (noteKind === "EvidenceRequest") {
      if (!noteDueLocal) {
        setNoteError("Vui lòng chọn hạn bổ sung chứng cứ.");
        return;
      }
      const parsedMs = new Date(noteDueLocal).getTime();
      if (Number.isNaN(parsedMs)) {
        setNoteError("Định dạng thời hạn không hợp lệ.");
        return;
      }
      dueUnixVal = Math.floor(parsedMs / 1000);
    }

    if (noteKind === "DeclineAssignment") {
      setDeclineConfirmOpen(true);
      return;
    }

    await executePostNote(dueUnixVal);
  };

  return (
    <div className="space-y-6">
      <ArbBreadcrumbs
        items={[
          { label: TERMS.ARBITRATION_PORTAL, href: VPAY_ROUTES.ARBITRATION_DASHBOARD },
          { label: "Hồ sơ", href: VPAY_ROUTES.ARBITRATION_CASES },
          { label: truncateMiddle(order.id, 6, 4) },
        ]}
      />

      {/* Top Action Header */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface-lowest p-5 shadow-card lg:flex-row lg:items-center">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" asChild className="-ml-2 min-h-9">
              <Link href={VPAY_ROUTES.ARBITRATION_CASES}>
                <ArrowLeft className="h-4 w-4" />
                Hồ sơ
              </Link>
            </Button>
            <CopyableId value={order.id} label="mã giao dịch" />
            <StatusBadge status={order.phase} />
            <SlaUrgencyChip dueUnix={dueUnix} />
          </div>

          <h2 className="text-xl font-bold tracking-tight text-vpay-ink">
            {order.terms.title}
          </h2>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-vpay-muted">
            <span>
              Hạn xử lý:{" "}
              <strong className="font-mono-tabular text-vpay-ink">
                {formatUnixTimestampVi(dueUnix)}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span>Người bán:</span>
              <CopyableId value={order.seller} label="ví người bán" head={5} tail={4} />
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span>Người mua:</span>
              {order.buyer ? (
                <CopyableId value={order.buyer} label="ví người mua" head={5} tail={4} />
              ) : (
                <span>—</span>
              )}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <EscrowAmount
            amount={principalMinor}
            asset={assetCode}
            vndAmount={lockedVndTotal}
            indicativeFxRate={lockedVndTotal ? undefined : fxRateNum}
            indicativeFxDen={fxRateDen}
            vndLabelMode={vndInfo.mode}
            size="lg"
            className="mr-1"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={reconciling}
            onClick={() => void handleReconcile()}
            className="min-h-9"
          >
            <RefreshCw
              className={`h-4 w-4 ${reconciling ? "animate-spin motion-reduce:animate-none" : ""}`}
            />
            Đối soát Stellar
          </Button>
          {inDecidePhase && isAssignedResolver && !declined && (
            <>
              <Button variant="outline" size="sm" asChild className="min-h-9">
                <Link href={VPAY_ROUTES.ARBITRATION_PREPARE(order.id)}>
                  <FileSearch className="h-4 w-4" />
                  Chuẩn bị & Dự thảo
                </Link>
              </Button>
              <Button variant="accent" size="sm" asChild className="min-h-9">
                <Link href={VPAY_ROUTES.ARBITRATION_EXECUTE(order.id)}>
                  <Gavel className="h-4 w-4" />
                  Ký phán quyết
                </Link>
              </Button>
            </>
          )}
        </div>
      </div>

      {declined && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>
            Bạn đã từ chối phân công cho phiên bản giao dịch #{order.revision}
          </AlertTitle>
          <AlertDescription>
            Hồ sơ đang chờ Quản trị viên phân công lại cho Trọng tài viên khác. Bạn
            không thể ký thực thi phán quyết trên phiên bản này.
          </AlertDescription>
        </Alert>
      )}

      {!isAssignedResolver && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Hồ sơ chưa được gán cho ví hiện tại</AlertTitle>
          <AlertDescription className="mt-1 flex flex-wrap items-center gap-2">
            <span>Trọng tài viên hiện tại:</span>
            {order.assigned ? (
              <CopyableId value={order.assigned} label="ví trọng tài viên" />
            ) : (
              <span>Chưa phân công</span>
            )}
          </AlertDescription>
        </Alert>
      )}

      {pendingJuryVerdict?.isPendingOnchain && (
        <Alert variant="emerald" className="border-vpay-emerald/40 bg-vpay-emerald/5">
          <Users className="h-4 w-4 text-vpay-emerald" />
          <AlertTitle className="flex flex-wrap items-center gap-2">
            <span>
              {TERMS.JURY} đã có phán quyết ({pendingJuryVerdict.buyerVotes}-
              {pendingJuryVerdict.sellerVotes})
            </span>
            <Badge variant="warning" className="text-[11px]">
              Chờ thực thi trên chuỗi
            </Badge>
          </AlertTitle>
          <AlertDescription className="mt-2 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span>
                Kết luận:{" "}
                <strong>
                  {pendingJuryVerdict.winnerSide === "SELLER"
                    ? `Người bán thắng (${TERMS.RELEASE} 100%)`
                    : pendingJuryVerdict.needsReturn
                      ? `Người mua thắng — ${TERMS.REFUND} & Yêu cầu trả hàng`
                      : `Người mua thắng (${TERMS.REFUND} 100%)`}
                </strong>
              </span>
              <span>• Hồ sơ Hội đồng:</span>
              <CopyableId value={pendingJuryVerdict.caseId} label="mã hồ sơ Hội đồng" />
            </div>
            {inDecidePhase && isAssignedResolver && !declined && (
              <Button variant="accent" size="sm" asChild className="min-h-9 shrink-0">
                <Link href={VPAY_ROUTES.ARBITRATION_EXECUTE(order.id)}>
                  <Gavel className="h-4 w-4" />
                  Kiểm tra & Thực thi phán quyết
                </Link>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 Columns */}
        <div className="space-y-6 lg:col-span-2">
          <SharedTransactionTimeline
            currentStatus={order.phase}
            txCode={truncateMiddle(order.id, 6, 4)}
          />

          {/* Clean Evidence Grid */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                    Kho chứng cứ SHA-256 ({order.evidence.length})
                  </CardTitle>
                  <CardDescription>
                    Toàn bộ tệp được băm SHA-256 và gắn mốc thời gian nộp từ hai bên.
                  </CardDescription>
                </div>
                {order.evidence.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setPreviewId(order.evidence[0].id);
                      setPreviewOpen(true);
                    }}
                    className="min-h-9"
                  >
                    <Eye className="h-4 w-4" />
                    Mở trình thẩm định
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {order.evidence.length === 0 ? (
                <p className="text-xs text-vpay-muted">
                  Chưa có tệp chứng cứ nào được nộp cho hồ sơ này.
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {order.evidence.map((ev) => {
                    const meta = inferEvidenceKind(
                      ev.name,
                      (ev as { type?: string }).type
                    );
                    const TypeIcon =
                      meta.kind === "video"
                        ? Film
                        : meta.kind === "pdf"
                          ? FileText
                          : ImageIcon;
                    const roleLabel = getPartyRoleLabel(ev.actor, order);
                    const isBuyer = ev.actor === order.buyer;

                    return (
                      <div
                        key={ev.id}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface-low/40 p-3.5"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-lowest text-vpay-emerald">
                                <TypeIcon className="h-4 w-4" />
                              </span>
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-vpay-ink">
                                  {ev.name}
                                </div>
                                <div className="text-[11px] text-vpay-muted">
                                  {meta.label}
                                </div>
                              </div>
                            </div>
                            <Badge
                              variant={isBuyer ? "destructive" : "emerald"}
                              className="shrink-0 text-[11px]"
                            >
                              {roleLabel}
                            </Badge>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-vpay-muted">
                            <span>Nộp lúc: {formatUnixTimestampVi(ev.at)}</span>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-vpay-muted">SHA-256:</span>
                            <CopyableId
                              value={ev.hash}
                              label={`mã SHA-256 của ${ev.name}`}
                              head={8}
                              tail={6}
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Xem bằng chứng ${ev.name}`}
                            onClick={() => {
                              setPreviewId(ev.id);
                              setPreviewOpen(true);
                            }}
                            className="min-h-9 flex-1 bg-surface-lowest"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Xem tệp
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            asChild
                            className="min-h-9 flex-1 bg-surface-lowest"
                          >
                            <a
                              href={escrowService.getEvidenceDownloadUrl(
                                order.id,
                                ev.id
                              )}
                              download={ev.name}
                              aria-label={`Tải về bằng chứng ${ev.name}`}
                            >
                              <Download className="h-3.5 w-3.5" />
                              Tải về
                            </a>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Read-only Settlement Proposals */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Handshake className="h-4 w-4 text-vpay-emerald" />
                Đề xuất thỏa thuận giữa hai bên ({proposals.length})
              </CardTitle>
              <CardDescription>
                Chế độ chỉ xem cho Trọng tài viên. Hiển thị các phương án đang chờ,
                đã đồng ý hoặc đã bị từ chối giữa Người mua và Người bán.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {proposalError && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="text-xs">
                    {proposalError}
                  </AlertDescription>
                </Alert>
              )}

              {proposals.length === 0 ? (
                <p className="text-xs text-vpay-muted">
                  Chưa có đề xuất thỏa thuận song phương nào được gửi trong giao dịch này.
                </p>
              ) : (
                proposals.map((proposal) => {
                  const stateMeta = PROPOSAL_STATE_META[proposal.state] ?? {
                    label: proposal.state,
                    variant: "outline" as const,
                  };
                  const proposerLabel =
                    proposal.proposer === order.seller
                      ? "Người bán đề xuất"
                      : proposal.proposer === order.buyer
                        ? "Người mua đề xuất"
                        : truncateMiddle(proposal.proposer, 6, 4);

                  return (
                    <div
                      key={proposal.id}
                      className="space-y-3 rounded-xl border border-border bg-surface-low/40 p-3.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={stateMeta.variant}>
                            {stateMeta.label}
                          </Badge>
                          <span className="font-semibold text-vpay-ink">
                            {proposerLabel}
                          </span>
                          <Badge variant="outline" className="font-mono-tabular">
                            Phiên bản #{proposal.revision}
                          </Badge>
                        </div>
                        <CopyableId value={proposal.id} label="mã thỏa thuận" />
                      </div>

                      <PayoutSplitSummary
                        asset={assetCode}
                        totalBaseUnits={principalMinor}
                        buyerBaseUnits={proposal.buyer_share}
                        vndTotal={lockedVndTotal}
                        fxRateNum={fxRateNum}
                        fxRateDen={fxRateDen}
                        needsReturn={Boolean(proposal.needs_return)}
                      />

                      {proposal.return_fee_payer && (
                        <p className="text-vpay-muted">
                          Bên chịu phí hoàn hàng:{" "}
                          <strong className="text-vpay-ink">
                            {proposal.return_fee_payer === "buyer"
                              ? "Người mua"
                              : "Người bán"}
                          </strong>
                        </p>
                      )}

                      <div className="rounded-lg border border-border bg-surface-lowest p-2.5 text-vpay-ink">
                        <p className="whitespace-pre-wrap break-words">
                          {proposal.rationale}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-vpay-muted">
                        <span>
                          Hết hạn phản hồi: {formatUnixTimestampVi(proposal.expires)}
                        </span>
                        {proposal.state === "ACCEPTED" &&
                          inDecidePhase &&
                          isAssignedResolver &&
                          !declined && (
                            <Button
                              variant="outline"
                              size="sm"
                              asChild
                              className="min-h-9"
                            >
                              <Link href={VPAY_ROUTES.ARBITRATION_EXECUTE(order.id)}>
                                Áp dụng ở bước Ký phán quyết
                              </Link>
                            </Button>
                          )}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {/* Resolver Notes Composer */}
          {canPostResolverNotes && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Scale className="h-4 w-4 text-vpay-emerald" />
                  Nghiệp vụ Trọng tài & Ghi chú hồ sơ
                </CardTitle>
                <CardDescription>
                  Các thao tác cập nhật hồ sơ yêu cầu phiên đăng nhập mới trong vòng
                  10 phút gần nhất.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <FreshAuthPrompt
                  address={user.address}
                  connect={session.connect}
                  reactiveRequired={needsReauth}
                  onReauthenticated={() => setNeedsReauth(false)}
                  title="Xác thực ví trước khi ghi nhận nghiệp vụ"
                />

                <form onSubmit={handleSubmitNote} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="resolver-note-kind">Loại thao tác</Label>
                      <Select
                        value={noteKind}
                        onValueChange={(v) => setNoteKind(v as ResolverNoteKind)}
                      >
                        <SelectTrigger id="resolver-note-kind">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {RESOLVER_NOTE_KINDS.map((k) => (
                            <SelectItem key={k.value} value={k.value}>
                              {k.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {noteKind === "EvidenceRequest" && (
                      <div className="space-y-2">
                        <Label htmlFor="resolver-note-target">
                          Bên cần cung cấp
                        </Label>
                        <Select
                          value={noteTarget}
                          onValueChange={(v) =>
                            setNoteTarget(v as "buyer" | "seller")
                          }
                        >
                          <SelectTrigger id="resolver-note-target">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="buyer">Người mua</SelectItem>
                            <SelectItem value="seller">Người bán</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>

                  {noteKind === "EvidenceRequest" && (
                    <div className="space-y-2">
                      <Label htmlFor="ev-due">Hạn bổ sung chứng cứ</Label>
                      <Input
                        id="ev-due"
                        type="datetime-local"
                        value={noteDueLocal}
                        onChange={(e) => setNoteDueLocal(e.target.value)}
                        required
                      />
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="resolver-note-content">Nội dung</Label>
                    <Textarea
                      id="resolver-note-content"
                      rows={3}
                      value={noteContent}
                      onChange={(e) => setNoteContent(e.target.value)}
                      placeholder="Nhập nhận định thẩm định, yêu cầu bằng chứng hoặc lý do tiếp nhận/từ chối..."
                      required
                    />
                  </div>

                  {noteError && (
                    <Alert variant="destructive">
                      <AlertTriangle className="h-4 w-4" />
                      <AlertTitle>Không thể lưu thao tác</AlertTitle>
                      <AlertDescription className="space-y-2 text-xs">
                        <p>{noteError}</p>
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

                  {noteSuccess && (
                    <Alert variant="emerald">
                      <CheckCircle2 className="h-4 w-4" />
                      <AlertTitle>{noteSuccess}</AlertTitle>
                    </Alert>
                  )}

                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      variant={
                        noteKind === "DeclineAssignment"
                          ? "destructive"
                          : "accent"
                      }
                      disabled={noteBusy}
                      className="min-h-10"
                    >
                      <Send className="h-4 w-4" />
                      {noteBusy
                        ? "Đang lưu..."
                        : noteKind === "DeclineAssignment"
                          ? "Gửi từ chối phân công"
                          : "Lưu vào hồ sơ"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          {/* Terms & Full Notes Thread */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Trao đổi & Ghi chú nghiệp vụ ({notes.length})
              </CardTitle>
              <CardDescription>
                Bao gồm nội dung khiếu nại, phản hồi từ hai bên và ghi chú thẩm định
                nội bộ của Trọng tài viên.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {notes.length === 0 ? (
                <p className="text-xs text-vpay-muted">Chưa có ghi chú.</p>
              ) : (
                [...notes].reverse().map((n) => (
                  <div
                    key={n.id}
                    className="rounded-xl border border-border bg-surface-low/50 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary">{getLiveLabel(n.kind)}</Badge>
                        <span className="font-semibold text-vpay-ink">
                          {n.actorLabel}
                        </span>
                        {n.scope === "staff" && (
                          <Badge variant="outline">Nội bộ Trọng tài</Badge>
                        )}
                      </div>
                      <span className="font-mono-tabular text-vpay-muted">
                        {formatUnixTimestampVi(n.at)}
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-vpay-ink">
                      {n.content}
                    </p>
                    {n.due && (
                      <p className="mt-1.5 font-medium text-amber-700">
                        Hạn bổ sung: {formatUnixTimestampVi(n.due)}
                      </p>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Terms, Shipments, Receipts, Technical Details */}
        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Điều khoản hợp đồng</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div>
                <span className="font-semibold text-vpay-muted">Cam kết sản phẩm:</span>
                <p className="mt-1 whitespace-pre-wrap text-vpay-ink">
                  {order.terms.commitments}
                </p>
              </div>
              <div>
                <span className="font-semibold text-vpay-muted">
                  Điều kiện hoàn trả:
                </span>
                <p className="mt-1 whitespace-pre-wrap text-vpay-ink">
                  {order.terms.returnTerms}
                </p>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-2.5">
                <span className="text-vpay-muted">
                  {TERMS.INSPECTION} / Hoàn hàng:
                </span>
                <span className="font-semibold text-vpay-ink">
                  {formatDurationVi(order.terms.inspection)} /{" "}
                  {formatDurationVi(order.terms.return_window)}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Truck className="h-4 w-4 text-vpay-emerald" />
                Vận chuyển & Sổ cái
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {order.shipments.length === 0 ? (
                <p className="text-vpay-muted">Chưa có vận đơn nào được khai báo.</p>
              ) : (
                order.shipments.map((s) => (
                  <div
                    key={s.leg}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-low/50 p-2.5"
                  >
                    <div className="space-y-1">
                      <span className="font-semibold text-vpay-ink">
                        {s.leg === "return" ? "Chiều hoàn" : "Chiều đi"}
                      </span>
                      <div>
                        <CopyableId value={s.tracking} label="mã vận đơn" full />
                      </div>
                    </div>
                    <StatusBadge status={s.status} />
                  </div>
                ))
              )}

              {order.ledgerReceipts.map((lr) => (
                <div
                  key={`${lr.revision}-${lr.hash}`}
                  className="space-y-1.5 rounded-lg border border-border p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge status={lr.phase} />
                    <span className="font-mono-tabular text-vpay-muted">
                      Phiên bản #{lr.revision}
                    </span>
                  </div>
                  {lr.hash && <StellarTxBadge hash={lr.hash} />}
                </div>
              ))}

              <TechDetails>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>Mã giao dịch đầy đủ:</span>
                    <CopyableId value={order.id} label="mã giao dịch" full />
                  </div>
                  {order.contract && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>Hợp đồng Soroban:</span>
                      <CopyableId value={order.contract} label="mã hợp đồng" />
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span>Phiên bản ký quỹ:</span>
                    <span className="font-mono-tabular font-semibold text-vpay-ink">
                      #{order.revision}
                    </span>
                  </div>
                </div>
              </TechDetails>
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmActionDialog
        open={declineConfirmOpen}
        onOpenChange={setDeclineConfirmOpen}
        tone="destructive"
        title="Xác nhận từ chối phân công hồ sơ"
        description={`Bạn đang từ chối thụ lý hồ sơ ${truncateMiddle(order.id, 6, 4)} (phiên bản #${order.revision}).`}
        confirmLabel="Xác nhận từ chối"
        busy={noteBusy}
        onConfirm={() => executePostNote()}
      >
        <div className="space-y-2 text-xs">
          <p className="text-vpay-ink">
            Sau khi từ chối, Quản trị viên sẽ nhận được cảnh báo để phân công lại cho
            Trọng tài viên khác và bạn sẽ không thể ký phán quyết cho phiên bản này.
          </p>
          <div className="rounded-lg border border-border bg-surface-lowest p-2.5 text-vpay-ink">
            <strong>Lý do:</strong> {noteContent.trim()}
          </div>
        </div>
      </ConfirmActionDialog>

      <EvidencePreviewDialog
        dealId={order.id}
        items={order.evidence}
        buyerAddress={order.buyer}
        sellerAddress={order.seller}
        initialItemId={previewId}
        open={previewOpen}
        onOpenChange={setPreviewOpen}
      />
    </div>
  );
}
