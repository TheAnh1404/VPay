"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Eye,
  FileText,
  FolderLock,
  Gavel,
  MessageSquareReply,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Scale,
  SendToBack,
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
import { SharedTransactionTimeline } from "@/components/shared/SharedTransactionTimeline";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { Timeline } from "@/components/shared/Timeline";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  getDealAsset,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import { EvidencePreviewDialog } from "@/components/features/disputes/EvidencePreviewDialog";
import { SettlementProposals } from "@/components/features/disputes/SettlementProposals";
import { EscalateToJuryModal } from "@/components/features/jury/EscalateToJuryModal";
import { DisputeSubNav } from "@/components/features/returns/DisputeSubNav";
import {
  extractDecisionSummary,
  extractDisputeNotes,
  getPartyRoleLabel,
  isTerminalPhase,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import {
  formatDurationVi,
  formatUnixTimestampVi,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import { label as phaseLabel } from "@/components/live/model";
import type { TimelineEvent } from "@/types/vpay";

interface DisputeDetailViewProps {
  disputeId: string;
}

export function DisputeDetailView({ disputeId }: DisputeDetailViewProps) {
  const { user } = useAccount();
  const {
    order,
    loading,
    reconciling,
    error,
    errorStatus,
    refresh,
    reconcile,
  } = useLiveOrder(disputeId, 12000);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);
  const [juryModalOpen, setJuryModalOpen] = useState(false);

  const notes = useMemo(() => (order ? extractDisputeNotes(order) : []), [order]);
  const decision = useMemo(
    () => (order ? extractDecisionSummary(order) : null),
    [order]
  );

  const timelineEvents = useMemo<TimelineEvent[]>(() => {
    if (!order) return [];
    return [...order.history]
      .reverse()
      .map((h) => {
        const actorRole: TimelineEvent["actor"] =
          h.actor === order.buyer
            ? "BUYER"
            : h.actor === order.seller
              ? "SELLER"
              : h.actor === order.assigned
                ? "ARBITRATOR"
                : h.kind === "EscrowConfirmed"
                  ? "STELLAR_CONTRACT"
                  : "SYSTEM";
        const parsed = (() => {
          try {
            return JSON.parse(h.body) as Record<string, unknown>;
          } catch {
            return {};
          }
        })();
        const summary =
          typeof parsed.content === "string"
            ? parsed.content
            : typeof parsed.reason === "string"
              ? parsed.reason
              : typeof parsed.hash === "string"
                ? `Hash: ${truncateMiddle(parsed.hash, 8, 6)}`
                : h.body;

        return {
          id: String(h.id),
          title: phaseLabel(h.kind),
          description: summary || "Cập nhật trạng thái hồ sơ",
          timestamp: String(h.at),
          actor: actorRole,
          status:
            h.kind === "dispute" || h.kind === "DeclineAssignment"
              ? "danger"
              : "completed",
          stellarTxHash:
            typeof parsed.hash === "string" && parsed.hash.length === 64
              ? parsed.hash
              : undefined,
        };
      });
  }, [order]);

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
  const isBuyer = order.buyer === wallet;
  const isSeller = order.seller === wallet;
  const countdown = getUnixCountdownParts(order.deadline);
  const returnShipment = order.shipments.find((s) => s.leg === "return");
  const outboundShipment = order.shipments.find((s) => s.leg === "outbound");

  return (
    <div className="space-y-6">
      <DisputeSubNav order={order} currentScreenLabel="Hồ sơ chi tiết" />

      {/* Phase Guidance & Primary CTAs */}
      <Card className="border-primary/20 bg-surface-lowest">
        <CardContent className="flex flex-col justify-between gap-4 pt-6 lg:flex-row lg:items-center">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={order.phase} />
              <Badge variant="outline" className="font-mono-tabular">
                Escrow Rev #{order.revision}
              </Badge>
              {order.assigned ? (
                <Badge variant="emerald">
                  <Scale className="h-3 w-3" />
                  Trọng tài: {truncateMiddle(order.assigned, 5, 4)}
                </Badge>
              ) : (
                <Badge variant="warning">Chờ Admin phân công trọng tài</Badge>
              )}
            </div>

            <h1 className="text-xl font-bold text-vpay-ink">
              {order.terms.title}
            </h1>

            <div className="flex flex-wrap items-center gap-4 text-xs text-vpay-muted">
              <span>
                Vai trò của bạn:{" "}
                <strong className="text-vpay-ink">
                  {isBuyer ? "Người mua" : isSeller ? "Người bán" : "Bên liên quan"}
                </strong>
              </span>
              {!isTerminalPhase(order.phase) && order.deadline > 0 && (
                <span className="inline-flex items-center gap-1 font-mono-tabular text-vpay-ink">
                  <Clock className="h-3.5 w-3.5 text-amber-600" />
                  {countdown.expired
                    ? "Đã đến hạn xử lý"
                    : `Còn ${countdown.label}`}{" "}
                  ({formatUnixTimestampVi(order.deadline)})
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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

            {!isTerminalPhase(order.phase) && (
              <Button variant="outline" size="sm" asChild>
                <Link href={VPAY_ROUTES.APP_DISPUTE_EVIDENCE(order.id)}>
                  <FolderLock className="h-4 w-4" />
                  Nộp chứng cứ ({order.evidence.length})
                </Link>
              </Button>
            )}

            {["Disputed", "ReturnDisputed", "ReturnRequired", "ReturnInspect"].includes(
              order.phase
            ) &&
              (isBuyer || isSeller) && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={VPAY_ROUTES.APP_DISPUTE_RESPOND(order.id)}>
                    <MessageSquareReply className="h-4 w-4" />
                    Gửi phản hồi
                  </Link>
                </Button>
              )}

            {order.phase === "ReturnRequired" && isBuyer && !returnShipment && (
              <Button variant="accent" size="sm" asChild>
                <Link href={VPAY_ROUTES.APP_DISPUTE_RETURN_SUBMIT(order.id)}>
                  <SendToBack className="h-4 w-4" />
                  Khai vận đơn hoàn trả
                </Link>
              </Button>
            )}

            {order.phase === "ReturnInspect" && isSeller && (
              <Button variant="accent" size="sm" asChild>
                <Link href={VPAY_ROUTES.APP_DISPUTE_RETURN_INSPECT(order.id)}>
                  <PackageCheck className="h-4 w-4" />
                  Kiểm tra hàng hoàn
                </Link>
              </Button>
            )}

            {decision?.hasDecision && (
              <Button variant="default" size="sm" asChild>
                <Link href={VPAY_ROUTES.APP_DISPUTE_DECISION(order.id)}>
                  <Gavel className="h-4 w-4" />
                  Xem phán quyết
                </Link>
              </Button>
            )}

            {(order.phase === "Disputed" || order.phase === "ReturnDisputed") &&
              (isBuyer || isSeller) && (
                <Button
                  type="button"
                  variant="emerald"
                  size="sm"
                  onClick={() => setJuryModalOpen(true)}
                >
                  <Users className="h-4 w-4" />
                  Đưa ra Hội đồng 9 người
                </Button>
              )}
          </div>
        </CardContent>
      </Card>

      <EscalateToJuryModal
        open={juryModalOpen}
        onOpenChange={setJuryModalOpen}
        presetDealId={order.id}
      />

      {/* Financial & Parties Snapshot */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-vpay-muted">
              Đang khóa trên Soroban
            </CardTitle>
          </CardHeader>
          <CardContent>
            <EscrowAmount
              amount={
                order.financial.lockedMinor || order.financial.lockedStroops
              }
              asset={getDealAsset(order)}
              vndAmount={getDealVndInfo(order).vndAmount}
              vndLabelMode={getDealVndInfo(order).mode}
              size="lg"
              showNetwork
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-vpay-muted">
              Phân bổ đã quyết toán
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-vpay-muted">Phần của người mua</span>
              <EscrowAmount
                amount={
                  order.financial.allocatedBuyerMinor ??
                  order.financial.paidBuyerStroops
                }
                asset={getDealAsset(order)}
                size="sm"
              />
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-vpay-muted">Phần của người bán</span>
              <EscrowAmount
                amount={
                  order.financial.allocatedSellerMinor ??
                  order.financial.paidSellerStroops
                }
                asset={getDealAsset(order)}
                size="sm"
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-vpay-muted">
              Các bên & Thời hạn điều khoản
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-vpay-muted">Người bán:</span>
              <span className="font-mono-tabular font-medium text-vpay-ink">
                {truncateMiddle(order.seller, 6, 4)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-vpay-muted">Người mua:</span>
              <span className="font-mono-tabular font-medium text-vpay-ink">
                {order.buyer ? truncateMiddle(order.buyer, 6, 4) : "—"}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-vpay-muted">Hạn hoàn hàng / hậu kiểm:</span>
              <span className="font-medium text-vpay-ink">
                {formatDurationVi(order.terms.return_window)} /{" "}
                {formatDurationVi(order.terms.inspection)}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main 2-column Detail */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Interactive Lifecycle Diagram */}
          <SharedTransactionTimeline
            currentStatus={order.phase}
            txCode={truncateMiddle(order.id, 6, 4)}
          />

          {/* Notes & Dispute Communication */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">
                  Diễn biến giải trình & Ghi chú hồ sơ
                </CardTitle>
                <CardDescription>
                  Lý do mở khiếu nại, yêu cầu bổ sung chứng cứ và phản hồi của hai bên
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link href={VPAY_ROUTES.APP_DISPUTE_RESPOND(order.id)}>
                  Gửi phản hồi
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {notes.length === 0 ? (
                <p className="text-xs text-vpay-muted">
                  Chưa có phản hồi hoặc ghi chú nào được ghi nhận.
                </p>
              ) : (
                notes.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-lg border border-border bg-surface-low/50 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            n.kind === "EvidenceRequest"
                              ? "warning"
                              : n.kind === "dispute"
                                ? "destructive"
                                : "secondary"
                          }
                        >
                          {phaseLabel(n.kind)}
                        </Badge>
                        <span className="text-xs font-semibold text-vpay-ink">
                          {n.actorLabel}
                        </span>
                        {n.target && (
                          <Badge variant="outline" className="text-[10px]">
                            Yêu cầu: {n.target === "buyer" ? "Người mua" : "Người bán"}
                          </Badge>
                        )}
                      </div>
                      <span className="font-mono-tabular text-[11px] text-vpay-muted">
                        {formatUnixTimestampVi(n.at)}
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-vpay-ink">
                      {n.content}
                    </p>
                    {n.due && (
                      <p className="mt-1.5 text-xs text-amber-700">
                        Hạn bổ sung: {formatUnixTimestampVi(n.due)}
                      </p>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>

           <SettlementProposals order={order} wallet={wallet} />
           {/* Timeline */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Nhật ký sự kiện giao dịch</CardTitle>
            </CardHeader>
            <CardContent>
              {timelineEvents.length === 0 ? (
                <p className="text-xs text-vpay-muted">Chưa có sự kiện.</p>
              ) : (
                <Timeline events={timelineEvents} />
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Evidence, Shipments, Receipts */}
        <div className="space-y-6">
          {/* Evidence Quick Card */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <div>
                <CardTitle className="text-base">
                  Chứng cứ SHA-256 ({order.evidence.length})
                </CardTitle>
                <CardDescription>
                  PNG, JPEG, PDF, WebM ≤ 5 MiB
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link href={VPAY_ROUTES.APP_DISPUTE_EVIDENCE(order.id)}>
                  Quản lý
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {order.evidence.length === 0 ? (
                <p className="text-xs text-vpay-muted">
                  Chưa có tệp chứng cứ nào được tải lên.
                </p>
              ) : (
                order.evidence.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-border bg-surface-low/50 p-2.5"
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
                      <code className="mt-1 block truncate font-mono-tabular text-[10px] text-vpay-muted">
                        SHA-256: {truncateMiddle(ev.hash, 10, 8)}
                      </code>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setPreviewItemId(ev.id);
                        setPreviewOpen(true);
                      }}
                      title="Xem trước & tải xuống"
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Shipments */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Truck className="h-4 w-4 text-vpay-emerald" />
                Vận chuyển mô phỏng
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {!outboundShipment && !returnShipment ? (
                <p className="text-vpay-muted">Chưa có vận đơn nào được khai báo.</p>
              ) : (
                order.shipments.map((s) => (
                  <div
                    key={s.leg}
                    className="rounded-lg border border-border bg-surface-low/50 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-vpay-ink">
                        {s.leg === "return" ? "Chiều hoàn trả" : "Chiều giao đi"}
                      </span>
                      <StatusBadge status={s.status} />
                    </div>
                    <div className="mt-1 font-mono-tabular text-vpay-muted">
                      Mã vận đơn: {s.tracking}
                    </div>
                    {s.last_at > 0 && (
                      <div className="mt-0.5 text-vpay-muted">
                        Cập nhật: {formatUnixTimestampVi(s.last_at)}
                      </div>
                    )}
                  </div>
                ))
              )}

              {["ReturnRequired", "ReturnInspect", "ReturnDisputed"].includes(
                order.phase
              ) && (
                <Button variant="outline" size="sm" className="w-full" asChild>
                  <Link href={VPAY_ROUTES.APP_DISPUTE_RETURN(order.id)}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Mở bảng theo dõi hoàn hàng
                  </Link>
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Stellar Receipts */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                Biên nhận Stellar Testnet
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {order.ledgerReceipts.length === 0 && order.receipts.length === 0 ? (
                <p className="text-xs text-vpay-muted">Chưa có biên nhận.</p>
              ) : (
                <>
                  {order.ledgerReceipts.map((lr) => (
                    <div
                      key={`${lr.revision}-${lr.hash}`}
                      className="space-y-1.5 rounded-lg border border-border p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <StatusBadge status={lr.phase} />
                        <span className="font-mono-tabular text-vpay-muted">
                          Rev #{lr.revision} • Ledger {lr.ledger}
                        </span>
                      </div>
                      {lr.hash && (
                        <StellarTxBadge hash={lr.hash} label="Soroban" />
                      )}
                    </div>
                  ))}
                  {order.receipts
                    .filter((r) => r.status !== "Confirmed")
                    .map((r) => (
                      <div
                        key={r.hash}
                        className="flex items-center justify-between rounded-lg border border-border bg-surface-low/50 p-2.5 text-xs"
                      >
                        <span className="font-medium text-vpay-ink">
                          {phaseLabel(r.action)}
                        </span>
                        <StatusBadge status={r.status} />
                      </div>
                    ))}
                </>
              )}
            </CardContent>
          </Card>

          {order.phase === "ReturnDisputed" && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Khiếu nại thứ cấp hàng hoàn</AlertTitle>
              <AlertDescription className="mt-1 space-y-2">
                <p>Hồ sơ đang ở trạng thái ReturnDisputed để tái phân xử.</p>
                <Button variant="outline" size="sm" asChild>
                  <Link href={VPAY_ROUTES.APP_DISPUTE_SECONDARY(order.id)}>
                    Mở trang tái phân xử
                  </Link>
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </div>
      </div>

      <EvidencePreviewDialog
        dealId={order.id}
        items={order.evidence}
        buyerAddress={order.buyer}
        sellerAddress={order.seller}
        initialItemId={previewItemId}
        open={previewOpen}
        onOpenChange={setPreviewOpen}
      />
    </div>
  );
}
