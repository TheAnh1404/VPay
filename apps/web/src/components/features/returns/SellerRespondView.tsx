"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  FolderLock,
  MessageSquareReply,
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { DisputeSubNav } from "@/components/features/returns/DisputeSubNav";
import { StateDisplay } from "@/components/shared/StateDisplay";
import {
  extractDisputeNotes,
  getErrorMessage,
  isDisputePhase,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS, phaseLabel as canonicalPhaseLabel } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import { label as phaseLabel } from "@/components/live/model";

interface SellerRespondViewProps {
  disputeId: string;
}

export function SellerRespondView({ disputeId }: SellerRespondViewProps) {
  const { pushToast } = useToast();
  const { user } = useAccount();
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    disputeId,
    12000
  );

  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);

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
  const canPostResponse = isParty && isDisputePhase(order.phase);
  const evidenceRequests = notes.filter((n) => n.kind === "EvidenceRequest");
  const partyResponses = notes.filter(
    (n) => n.kind === "Response" || n.kind === "dispute"
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(false);

    const trimmed = content.trim();
    if (!trimmed) {
      setSubmitError("Vui lòng nhập nội dung phản hồi hoặc giải trình.");
      return;
    }

    setSubmitting(true);
    try {
      await escrowService.postNote(order.id, {
        kind: "Response",
        content: trimmed,
      });
      setContent("");
      setSubmitSuccess(true);
      pushToast({
        tone: "emerald",
        title: "Đã gửi giải trình lên hồ sơ",
      });
      await refresh();
    } catch (err) {
      setSubmitError(getErrorMessage(err, "Không thể gửi phản hồi lên hồ sơ."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <DisputeSubNav order={order} currentScreenLabel="Phản hồi hồ sơ" />

      {evidenceRequests.length > 0 && (
        <Alert variant="warning">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Yêu cầu bổ sung từ Trọng tài viên</AlertTitle>
          <AlertDescription className="mt-2 space-y-2">
            {evidenceRequests.map((req) => (
              <div
                key={req.id}
                className="rounded-md border border-amber-500/30 bg-white/70 p-3 text-xs text-vpay-ink"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                  <span>
                    Đối tượng:{" "}
                    {req.target === "buyer" ? "Người mua" : "Người bán"}
                  </span>
                  {req.due && (
                    <span className="font-mono-tabular text-amber-800">
                      Hạn: {formatUnixTimestampVi(req.due)}
                    </span>
                  )}
                </div>
                <p className="mt-1">{req.content}</p>
              </div>
            ))}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Form Column */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MessageSquareReply className="h-4 w-4 text-vpay-emerald" />
              Gửi phản hồi / Giải trình chính thức
            </CardTitle>
            <CardDescription>
              Người bán và Người mua có thể gửi giải trình trực tiếp vào nhật ký hồ sơ khi vụ việc đang xử lý.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!canPostResponse ? (
              <Alert>
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Không thể gửi phản hồi mới</AlertTitle>
                <AlertDescription>
                  Chỉ Người mua hoặc Người bán được phép gửi phản hồi khi hồ sơ đang trong quy trình{" "}
                  {TERMS.DISPUTE.toLowerCase()} (trạng thái hiện tại:{" "}
                  <strong>{canonicalPhaseLabel(order.phase)}</strong>).
                </AlertDescription>
              </Alert>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="response-content">Nội dung giải trình</Label>
                  <Textarea
                    id="response-content"
                    rows={5}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Trình bày giải trình, đối chiếu chứng cứ hoặc đề xuất hướng giải quyết với Trọng tài viên..."
                    required
                  />
                </div>

                {submitError && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Gửi thất bại</AlertTitle>
                    <AlertDescription>{submitError}</AlertDescription>
                  </Alert>
                )}

                {submitSuccess && (
                  <Alert variant="emerald">
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertTitle>Đã ghi nhận phản hồi vào hồ sơ</AlertTitle>
                    <AlertDescription>
                      Nội dung đã được lưu và hiển thị cho cả hai bên cùng Trọng tài viên.
                    </AlertDescription>
                  </Alert>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Button variant="outline" size="sm" className="min-h-9" asChild>
                    <Link href={VPAY_ROUTES.APP_DISPUTE_EVIDENCE(order.id)}>
                      <FolderLock className="h-4 w-4" />
                      Đính kèm chứng cứ SHA-256
                    </Link>
                  </Button>
                  <Button type="submit" variant="accent" disabled={submitting}>
                    <Send className="h-4 w-4" />
                    {submitting ? "Đang gửi..." : "Gửi phản hồi"}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        {/* Thread History */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Lịch sử trao đổi ({partyResponses.length})
            </CardTitle>
            <CardDescription>Các giải trình đã ghi nhận</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {partyResponses.length === 0 ? (
              <p className="text-xs text-vpay-muted">
                Chưa có phản hồi nào được gửi.
              </p>
            ) : (
              [...partyResponses].reverse().map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-border bg-surface-low/50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="secondary">
                      {item.actorLabel} • {phaseLabel(item.kind)}
                    </Badge>
                    <span className="font-mono-tabular text-[11px] text-vpay-muted">
                      {formatUnixTimestampVi(item.at)}
                    </span>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-vpay-ink">
                    {item.content}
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
