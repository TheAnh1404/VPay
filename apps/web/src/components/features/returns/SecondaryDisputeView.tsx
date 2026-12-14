"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  FolderLock,
  Gavel,
  Scale,
  Send,
  Truck,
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { DisputeSubNav } from "@/components/features/returns/DisputeSubNav";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  getDealAsset,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import {
  extractDecisionSummary,
  extractDisputeNotes,
  getErrorMessage,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS, phaseLabel as canonicalPhaseLabel } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import { label as phaseLabel } from "@/components/live/model";

interface SecondaryDisputeViewProps {
  disputeId: string;
}

export function SecondaryDisputeView({ disputeId }: SecondaryDisputeViewProps) {
  const { pushToast } = useToast();
  const { user } = useAccount();
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    disputeId,
    12000
  );

  const [noteContent, setNoteContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitOk, setSubmitOk] = useState(false);

  const notes = useMemo(() => (order ? extractDisputeNotes(order) : []), [order]);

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
  const isParty = order.buyer === wallet || order.seller === wallet;
  const returnShipment = order.shipments.find((s) => s.leg === "return");
  const decision = extractDecisionSummary(order);
  const canRespond = isParty && order.phase === "ReturnDisputed";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitOk(false);
    const trimmed = noteContent.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      await escrowService.postNote(order.id, {
        kind: "Response",
        content: trimmed,
      });
      setNoteContent("");
      setSubmitOk(true);
      pushToast({
        tone: "emerald",
        title: "Đã gửi giải trình",
      });
      await refresh();
    } catch (err) {
      setSubmitError(getErrorMessage(err, "Không thể gửi phản hồi."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <DisputeSubNav order={order} currentScreenLabel={TERMS.RETURN_DISPUTED} />

      <Alert variant={order.phase === "ReturnDisputed" ? "destructive" : "default"}>
        <Scale className="h-4 w-4" />
        <AlertTitle className="flex flex-wrap items-center gap-2">
          <span>{TERMS.RETURN_DISPUTED}</span>
          <StatusBadge status={order.phase} />
        </AlertTitle>
        <AlertDescription className="mt-1">
          {order.phase === "ReturnDisputed"
            ? `Phát sinh khiếu nại đối với kiện hàng hoàn hoặc quá hạn hoàn hàng. Quỹ ký quỹ đang khóa để ${TERMS.ARBITRATOR} đánh giá lần cuối trước khi quyết toán.`
            : `Hồ sơ hiện đang ở trạng thái ${canonicalPhaseLabel(order.phase)}. Bạn vẫn có thể xem lại chứng cứ và phán quyết.`}
        </AlertDescription>
      </Alert>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Thông tin đối soát hàng hoàn
              </CardTitle>
              <CardDescription>
                Phiên bản #{order.revision} •{" "}
                {order.assigned
                  ? `${TERMS.ARBITRATOR}: ${truncateMiddle(order.assigned, 6, 4)}`
                  : `Chờ phân công ${TERMS.ARBITRATOR}`}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-surface-low/50 p-3.5">
                <div className="text-xs text-vpay-muted">Giá trị ký quỹ đang khóa</div>
                <div className="mt-1">
                  <EscrowAmount
                    amount={
                      order.financial.lockedMinor ||
                      order.financial.lockedStroops
                    }
                    asset={getDealAsset(order)}
                    vndAmount={getDealVndInfo(order).vndAmount}
                    vndLabelMode={getDealVndInfo(order).mode}
                    size="lg"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-border bg-surface-low/50 p-3.5">
                <div className="flex items-center gap-1.5 text-xs text-vpay-muted">
                  <Truck className="h-3.5 w-3.5" />
                  Vận đơn chiều hoàn
                </div>
                {returnShipment ? (
                  <div className="mt-1 space-y-1">
                    <div className="break-all font-mono-tabular text-sm font-bold text-vpay-ink">
                      {returnShipment.tracking}
                    </div>
                    <StatusBadge status={returnShipment.status} />
                  </div>
                ) : (
                  <div className="mt-1 text-xs text-vpay-muted">
                    Không có vận đơn hoàn
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {canRespond && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Bổ sung giải trình cho {TERMS.RETURN_DISPUTED.toLowerCase()}
                </CardTitle>
                <CardDescription>
                  Gửi ý kiến phản hồi trực tiếp cho {TERMS.ARBITRATOR} xem xét
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="sec-note">Nội dung phản hồi</Label>
                    <Textarea
                      id="sec-note"
                      rows={4}
                      value={noteContent}
                      onChange={(e) => setNoteContent(e.target.value)}
                      placeholder="Giải trình về tình trạng kiện hoàn, bằng chứng đóng gói/mở hộp..."
                      required
                    />
                  </div>

                  {submitError && (
                    <Alert variant="destructive">
                      <AlertTriangle className="h-4 w-4" />
                      <AlertTitle>Lỗi</AlertTitle>
                      <AlertDescription>{submitError}</AlertDescription>
                    </Alert>
                  )}

                  {submitOk && (
                    <Alert variant="emerald">
                      <CheckCircle2 className="h-4 w-4" />
                      <AlertTitle>
                        Đã ghi nhận phản hồi {TERMS.RETURN_DISPUTED.toLowerCase()}
                      </AlertTitle>
                    </Alert>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button variant="outline" size="sm" className="min-h-9" asChild>
                      <Link href={VPAY_ROUTES.APP_DISPUTE_EVIDENCE(order.id)}>
                        <FolderLock className="h-4 w-4" />
                        Nộp thêm chứng cứ ({order.evidence.length})
                      </Link>
                    </Button>
                    <Button type="submit" variant="accent" disabled={submitting}>
                      <Send className="h-4 w-4" />
                      {submitting ? "Đang gửi..." : "Gửi phản hồi"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Diễn biến hồ sơ</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {decision.hasDecision && (
              <Button variant="outline" size="sm" className="min-h-9 w-full" asChild>
                <Link href={VPAY_ROUTES.APP_DISPUTE_DECISION(order.id)}>
                  <Gavel className="h-4 w-4" />
                  Xem phán quyết
                </Link>
              </Button>
            )}

            {notes.length === 0 ? (
              <p className="text-vpay-muted">Chưa có ghi chú nào.</p>
            ) : (
              [...notes].reverse().map((n) => (
                <div
                  key={n.id}
                  className="rounded-lg border border-border bg-surface-low/50 p-3"
                >
                  <div className="flex items-center justify-between gap-1">
                    <Badge variant="secondary">
                      {n.actorLabel} • {phaseLabel(n.kind)}
                    </Badge>
                    <span className="font-mono-tabular text-[10px] text-vpay-muted">
                      {formatUnixTimestampVi(n.at)}
                    </span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-vpay-ink">
                    {n.content}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
