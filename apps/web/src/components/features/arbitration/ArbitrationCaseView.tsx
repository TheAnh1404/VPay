"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileSearch,
  FileText,
  Gavel,
  RefreshCw,
  Scale,
  Send,
  ShieldCheck,
  Truck,
  Users,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EvidencePreviewDialog } from "@/components/features/disputes/EvidencePreviewDialog";
import { SharedTransactionTimeline } from "@/components/shared/SharedTransactionTimeline";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import {
  extractDisputeNotes,
  getErrorMessage,
  getPartyRoleLabel,
  hasDeclinedCurrentRevision,
  isDisputePhase,
  isFreshAuthError,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import {
  formatDurationVi,
  formatUnixTimestampVi,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { extractPendingJuryVerdict } from "@/components/features/arb-ops/arb-ops-data";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { useWalletAccount } from "@/components/live/session";
import { label as phaseLabel } from "@/components/live/model";
import type { NoteKind } from "@/types/vpay";

interface ArbitrationCaseViewProps {
  caseId: string;
}

type ResolverNoteKind = Exclude<NoteKind, "Response">;

const RESOLVER_NOTE_KINDS: Array<{ value: ResolverNoteKind; label: string }> = [
  { value: "AcceptAssignment", label: "Tiếp nhận hồ sơ (AcceptAssignment)" },
  { value: "InternalNote", label: "Ghi chú nội bộ (InternalNote)" },
  { value: "EvidenceRequest", label: "Yêu cầu bổ sung chứng cứ (EvidenceRequest)" },
  { value: "DraftDecision", label: "Dự thảo kết luận (DraftDecision)" },
  { value: "DeclineAssignment", label: "Từ chối phân công (DeclineAssignment)" },
];

export function ArbitrationCaseView({ caseId }: ArbitrationCaseViewProps) {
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

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);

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

  const isAssignedResolver = order.assigned === user.address;
  const declined = hasDeclinedCurrentRevision(order, user.address);
  const inDecidePhase = ["Disputed", "ReturnDisputed"].includes(order.phase);
  const canPostResolverNotes = isAssignedResolver && isDisputePhase(order.phase);
  const countdown = getUnixCountdownParts(order.deadline);

  const handleReauth = async () => {
    setNoteError(null);
    try {
      await session.connect();
      setNeedsReauth(false);
    } catch (err) {
      setNoteError(getErrorMessage(err, "Xác thực lại ví thất bại."));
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

    let dueUnix: number | undefined;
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
      dueUnix = Math.floor(parsedMs / 1000);
    }

    setNoteBusy(true);
    try {
      await escrowService.postNote(order.id, {
        kind: noteKind,
        content,
        target: noteKind === "EvidenceRequest" ? noteTarget : undefined,
        due: dueUnix,
      });
      setNoteContent("");
      setNoteSuccess(`Đã lưu ${phaseLabel(noteKind)} vào hồ sơ.`);
      await refresh();
    } catch (err) {
      if (isFreshAuthError(err)) {
        setNeedsReauth(true);
      }
      setNoteError(getErrorMessage(err, "Không thể ghi chú hồ sơ."));
    } finally {
      setNoteBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface-lowest p-5 shadow-card lg:flex-row lg:items-center">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" asChild className="-ml-2">
              <Link href={VPAY_ROUTES.ARBITRATION_CASES}>
                <ArrowLeft className="h-4 w-4" />
                Hồ sơ
              </Link>
            </Button>
            <Badge variant="outline" className="font-mono-tabular">
              {truncateMiddle(order.id, 6, 4)}
            </Badge>
            <StatusBadge status={order.phase} />
            <Badge variant="secondary">Rev #{order.revision}</Badge>
          </div>
          <h1 className="text-xl font-bold text-vpay-ink">{order.terms.title}</h1>
          <div className="flex flex-wrap items-center gap-4 text-xs text-vpay-muted">
            <span className="inline-flex items-center gap-1 font-mono-tabular">
              <Clock className="h-3.5 w-3.5 text-amber-600" />
              Hạn: {formatUnixTimestampVi(order.deadline)} (
              {countdown.expired ? "Đã đến hạn" : countdown.label})
            </span>
            <span>Người bán: {truncateMiddle(order.seller, 6, 4)}</span>
            <span>
              Người mua:{" "}
              {order.buyer ? truncateMiddle(order.buyer, 6, 4) : "—"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <EscrowAmount
            amount={getDealPrincipalMinor(order)}
            asset={getDealAsset(order)}
            vndAmount={getDealVndInfo(order).vndAmount}
            vndLabelMode={getDealVndInfo(order).mode}
            size="lg"
            className="mr-2"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={reconciling}
            onClick={() => void reconcile()}
          >
            <RefreshCw
              className={`h-4 w-4 ${reconciling ? "animate-spin" : ""}`}
            />
            Đối soát Stellar
          </Button>
          {inDecidePhase && isAssignedResolver && !declined && (
            <>
              <Button variant="outline" size="sm" asChild>
                <Link href={VPAY_ROUTES.ARBITRATION_PREPARE(order.id)}>
                  <FileSearch className="h-4 w-4" />
                  Chuẩn bị phán quyết
                </Link>
              </Button>
              <Button variant="accent" size="sm" asChild>
                <Link href={VPAY_ROUTES.ARBITRATION_EXECUTE(order.id)}>
                  <Gavel className="h-4 w-4" />
                  Ký phán quyết Soroban
                </Link>
              </Button>
            </>
          )}
        </div>
      </div>

      {declined && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Bạn đã từ chối phân công cho phiên bản escrow #{order.revision}</AlertTitle>
          <AlertDescription>
            Hồ sơ đang chờ Quản trị viên phân công lại cho Trọng tài viên khác. Bạn
            không thể ký lệnh <code className="font-mono-tabular">decide</code> trên
            phiên bản này.
          </AlertDescription>
        </Alert>
      )}

      {!isAssignedResolver && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Hồ sơ chưa được gán cho ví hiện tại</AlertTitle>
          <AlertDescription>
            Trọng tài viên hiện tại:{" "}
            {order.assigned ? truncateMiddle(order.assigned, 6, 4) : "Chưa phân công"}.
          </AlertDescription>
        </Alert>
      )}

      {pendingJuryVerdict?.isPendingOnchain && (
        <Alert variant="emerald" className="border-vpay-emerald/40 bg-vpay-emerald/5">
          <Users className="h-4 w-4 text-vpay-emerald" />
          <AlertTitle className="flex flex-wrap items-center gap-2">
            <span>
              Hội đồng 9 Thẩm phán đã có phán quyết ({pendingJuryVerdict.buyerVotes}-
              {pendingJuryVerdict.sellerVotes})
            </span>
            <Badge variant="warning" className="font-mono-tabular text-[10px]">
              Chờ thực thi on-chain
            </Badge>
          </AlertTitle>
          <AlertDescription className="mt-2 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="space-y-1 text-xs">
              <p>
                Kết luận:{" "}
                <strong>
                  {pendingJuryVerdict.winnerSide === "SELLER"
                    ? "Người bán thắng (Giải ngân 100%)"
                    : pendingJuryVerdict.needsReturn
                      ? "Người mua thắng — Hoàn tiền & Yêu cầu trả hàng"
                      : "Người mua thắng (Hoàn 100%)"}
                </strong>{" "}
                • Hồ sơ Hội đồng{" "}
                <code className="font-mono-tabular">
                  {truncateMiddle(pendingJuryVerdict.caseId, 8, 6)}
                </code>
              </p>
            </div>
            {inDecidePhase && isAssignedResolver && !declined && (
              <Button variant="accent" size="sm" asChild className="shrink-0">
                <Link href={VPAY_ROUTES.ARBITRATION_EXECUTE(order.id)}>
                  <Gavel className="h-4 w-4" />
                  Thực thi phán quyết Hội đồng on-chain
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

          {/* Resolver Notes Composer */}
          {canPostResolverNotes && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Scale className="h-4 w-4 text-vpay-emerald" />
                  Nghiệp vụ Trọng tài & Ghi chú hồ sơ
                </CardTitle>
                <CardDescription>
                  Các thao tác của Trọng tài viên yêu cầu phiên đăng nhập còn hiệu lực
                  trong 10 phút gần nhất (≤ 600s).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={handleSubmitNote} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Loại thao tác</Label>
                      <Select
                        value={noteKind}
                        onValueChange={(v) => setNoteKind(v as ResolverNoteKind)}
                      >
                        <SelectTrigger>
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
                        <Label>Bên cần cung cấp</Label>
                        <Select
                          value={noteTarget}
                          onValueChange={(v) =>
                            setNoteTarget(v as "buyer" | "seller")
                          }
                        >
                          <SelectTrigger>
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
                      <AlertDescription className="space-y-2">
                        <p>{noteError}</p>
                        {needsReauth && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleReauth}
                          >
                            <WalletCards className="h-4 w-4" />
                            Xác thực lại ví Varial ngay (≤ 600s)
                          </Button>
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
                    <Button type="submit" variant="accent" disabled={noteBusy}>
                      <Send className="h-4 w-4" />
                      {noteBusy ? "Đang lưu..." : "Lưu vào hồ sơ"}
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
                Toàn bộ trao đổi & Ghi chú nghiệp vụ ({notes.length})
              </CardTitle>
              <CardDescription>
                Bao gồm khiếu nại, phản hồi các bên và ghi chú nội bộ nhân sự (scope=staff)
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {notes.length === 0 ? (
                <p className="text-xs text-vpay-muted">Chưa có ghi chú.</p>
              ) : (
                [...notes].reverse().map((n) => (
                  <div
                    key={n.id}
                    className="rounded-lg border border-border bg-surface-low/50 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary">{phaseLabel(n.kind)}</Badge>
                        <span className="font-semibold text-vpay-ink">
                          {n.actorLabel}
                        </span>
                        {n.scope === "staff" && (
                          <Badge variant="outline">Nội bộ</Badge>
                        )}
                      </div>
                      <span className="font-mono-tabular text-vpay-muted">
                        {formatUnixTimestampVi(n.at)}
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-vpay-ink">
                      {n.content}
                    </p>
                    {n.due && (
                      <p className="mt-1 text-amber-700">
                        Hạn bổ sung: {formatUnixTimestampVi(n.due)}
                      </p>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Terms, Evidence, Shipments, Receipts */}
        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Điều khoản hợp đồng</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div>
                <span className="text-vpay-muted">Cam kết: </span>
                <p className="mt-0.5 text-vpay-ink">{order.terms.commitments}</p>
              </div>
              <div>
                <span className="text-vpay-muted">Điều kiện hoàn trả: </span>
                <p className="mt-0.5 text-vpay-ink">{order.terms.returnTerms}</p>
              </div>
              <div className="flex justify-between pt-2">
                <span className="text-vpay-muted">Hậu kiểm / Hoàn hàng:</span>
                <span className="font-medium">
                  {formatDurationVi(order.terms.inspection)} /{" "}
                  {formatDurationVi(order.terms.return_window)}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                Chứng cứ SHA-256 ({order.evidence.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {order.evidence.length === 0 ? (
                <p className="text-xs text-vpay-muted">Chưa có tệp chứng cứ.</p>
              ) : (
                order.evidence.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-border p-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-vpay-ink">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
                        <span className="truncate">{ev.name}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-vpay-muted">
                        {getPartyRoleLabel(ev.actor, order)} •{" "}
                        {formatUnixTimestampVi(ev.at)}
                      </div>
                      <code className="mt-0.5 block truncate font-mono-tabular text-[10px] text-vpay-muted">
                        {truncateMiddle(ev.hash, 10, 8)}
                      </code>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setPreviewId(ev.id);
                          setPreviewOpen(true);
                        }}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" asChild>
                        <a
                          href={escrowService.getEvidenceDownloadUrl(
                            order.id,
                            ev.id
                          )}
                          download={ev.name}
                        >
                          <Download className="h-4 w-4" />
                        </a>
                      </Button>
                    </div>
                  </div>
                ))
              )}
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
              {order.shipments.map((s) => (
                <div
                  key={s.leg}
                  className="rounded-lg border border-border bg-surface-low/50 p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      {s.leg === "return" ? "Chiều hoàn" : "Chiều đi"}:{" "}
                      {s.tracking}
                    </span>
                    <StatusBadge status={s.status} />
                  </div>
                </div>
              ))}

              {order.ledgerReceipts.map((lr) => (
                <div
                  key={`${lr.revision}-${lr.hash}`}
                  className="space-y-1 rounded-lg border border-border p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <StatusBadge status={lr.phase} />
                    <span className="font-mono-tabular text-vpay-muted">
                      Rev #{lr.revision}
                    </span>
                  </div>
                  {lr.hash && <StellarTxBadge hash={lr.hash} />}
                </div>
              ))}

              <div className="flex items-center gap-1.5 pt-1 text-[11px] text-vpay-muted">
                <ShieldCheck className="h-3.5 w-3.5 text-vpay-emerald" />
                Sổ cái Soroban đồng bộ tự động qua worker
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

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
