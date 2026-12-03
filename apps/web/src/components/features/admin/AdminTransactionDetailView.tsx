"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  RefreshCw,
  Scale,
  ShieldCheck,
  Truck,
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
  getErrorMessage,
  getPartyRoleLabel,
  isFreshAuthError,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { useWalletAccount } from "@/components/live/session";
import { label as phaseLabel } from "@/components/live/model";
import type { LiveAdminUser } from "@/types/vpay";

interface AdminTransactionDetailViewProps {
  dealId: string;
}

export function AdminTransactionDetailView({
  dealId,
}: AdminTransactionDetailViewProps) {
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
  } = useLiveOrder(dealId, 12000);

  const [resolvers, setResolvers] = useState<LiveAdminUser[]>([]);
  const [resolverAddr, setResolverAddr] = useState("");
  const initializedAssignedRef = useRef<string | null>(null);
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [assignSuccess, setAssignSuccess] = useState<string | null>(null);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);

  useEffect(() => {
    void escrowService.admin
      .listUsers()
      .then((list) => {
        const activeResolvers = list.filter(
          (u) => Boolean(u.resolver) && !u.disabled
        );
        setResolvers(activeResolvers);
      })
      .catch(() => {
        // Non-blocking
      });
  }, []);

  useEffect(() => {
    if (!order?.assigned) return;
    const assignedKey = `${order.id}:${order.assigned}`;
    if (initializedAssignedRef.current !== assignedKey) {
      initializedAssignedRef.current = assignedKey;
      setResolverAddr(order.assigned);
    }
  }, [order?.id, order?.assigned]);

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

  const canAssign = ["Disputed", "ReturnDisputed"].includes(order.phase);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolverAddr.trim()) return;
    setAssignBusy(true);
    setAssignError(null);
    setAssignSuccess(null);
    setNeedsReauth(false);
    try {
      const res = await escrowService.invokeAction(order.id, user.address, {
        action: "assign",
        resolver: resolverAddr.trim(),
      });
      setAssignSuccess(`Đã ký lệnh phân công (${res.hash}).`);
      await refresh();
    } catch (err) {
      if (isFreshAuthError(err)) setNeedsReauth(true);
      setAssignError(
        getErrorMessage(err, "Không thể phân công Trọng tài viên.")
      );
    } finally {
      setAssignBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface-lowest p-5 shadow-card lg:flex-row lg:items-center">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" asChild className="-ml-2">
              <Link href={VPAY_ROUTES.ADMIN_TRANSACTIONS}>
                <ArrowLeft className="h-4 w-4" />
                Giao dịch
              </Link>
            </Button>
            <Badge variant="outline" className="font-mono-tabular">
              {truncateMiddle(order.id, 6, 4)}
            </Badge>
            <StatusBadge status={order.phase} />
            <Badge variant="secondary">Rev #{order.revision}</Badge>
          </div>
          <h1 className="text-xl font-bold text-vpay-ink">
            {order.terms.title}
          </h1>
          <div className="flex flex-wrap gap-4 text-xs text-vpay-muted">
            <span>Người bán: {truncateMiddle(order.seller, 6, 4)}</span>
            <span>
              Người mua:{" "}
              {order.buyer ? truncateMiddle(order.buyer, 6, 4) : "Chưa có"}
            </span>
            <span>
              Trọng tài:{" "}
              {order.assigned
                ? truncateMiddle(order.assigned, 6, 4)
                : "Chưa phân công"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <EscrowAmount
            amount={getDealPrincipalMinor(order)}
            asset={getDealAsset(order)}
            vndAmount={getDealVndInfo(order).vndAmount}
            vndLabelMode={getDealVndInfo(order).mode}
            size="lg"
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
        </div>
      </div>

      {/* Assign Resolver Panel */}
      {canAssign && (
        <Card className="border-primary/25">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Scale className="h-4 w-4 text-vpay-emerald" />
              Phân công Trọng tài viên (Soroban assign)
            </CardTitle>
            <CardDescription>
              Chỉ gán cho tài khoản có quyền resolver đang hoạt động và không phải
              Người mua/Người bán/Admin. Yêu cầu phiên đăng nhập ≤ 10 phút.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAssign} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Chọn từ danh sách Trọng tài viên</Label>
                  <Select
                    value={
                      resolvers.some((r) => r.address === resolverAddr)
                        ? resolverAddr
                        : ""
                    }
                    onValueChange={setResolverAddr}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Chọn resolver..." />
                    </SelectTrigger>
                    <SelectContent>
                      {resolvers.map((r) => (
                        <SelectItem key={r.address} value={r.address}>
                          {r.name} ({truncateMiddle(r.address, 6, 4)})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="admin-assign-addr">Địa chỉ ví Stellar</Label>
                  <Input
                    id="admin-assign-addr"
                    value={resolverAddr}
                    onChange={(e) => setResolverAddr(e.target.value)}
                    placeholder="G..."
                    className="font-mono-tabular"
                    required
                  />
                </div>
              </div>

              {assignError && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>Phân công thất bại</AlertTitle>
                  <AlertDescription className="space-y-2">
                    <p>{assignError}</p>
                    {needsReauth && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void session.connect().then(() => setNeedsReauth(false))
                        }
                      >
                        <WalletCards className="h-4 w-4" />
                        Xác thực lại ví Admin
                      </Button>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {assignSuccess && (
                <Alert variant="emerald">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertTitle>{assignSuccess}</AlertTitle>
                </Alert>
              )}

              <Button type="submit" variant="accent" disabled={assignBusy}>
                {assignBusy ? "Đang ký Varial..." : "Ký phân công Trọng tài"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <SharedTransactionTimeline
        currentStatus={order.phase}
        txCode={truncateMiddle(order.id, 6, 4)}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Shipments & Ledger Receipts */}
        <Card id="shipping">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Truck className="h-4 w-4 text-vpay-emerald" />
              Vận đơn & Biên nhận Stellar
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Vận chuyển mô phỏng
              </div>
              {order.shipments.length === 0 ? (
                <p className="text-xs text-vpay-muted">Chưa có vận đơn.</p>
              ) : (
                order.shipments.map((s) => (
                  <div
                    key={s.leg}
                    className="flex items-center justify-between rounded-lg border border-border bg-surface-low/50 p-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold">
                        {s.leg === "return" ? "Chiều hoàn" : "Chiều đi"}:{" "}
                        <span className="font-mono-tabular">{s.tracking}</span>
                      </div>
                      <div className="text-vpay-muted">
                        Cập nhật: {formatUnixTimestampVi(s.last_at)}
                      </div>
                    </div>
                    <StatusBadge status={s.status} />
                  </div>
                ))
              )}
            </div>

            <div id="receipts" className="space-y-2 border-t border-border pt-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                <ShieldCheck className="h-3.5 w-3.5 text-vpay-emerald" />
                Ledger Receipts & Intents
              </div>
              {order.ledgerReceipts.map((lr) => (
                <div
                  key={`${lr.revision}-${lr.hash}`}
                  className="space-y-1.5 rounded-lg border border-border p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <StatusBadge status={lr.phase} />
                    <span className="font-mono-tabular text-vpay-muted">
                      Rev #{lr.revision} • Ledger {lr.ledger}
                    </span>
                  </div>
                  {lr.hash && <StellarTxBadge hash={lr.hash} />}
                </div>
              ))}
              {order.receipts.map((r) => (
                <div
                  key={r.hash}
                  className="flex items-center justify-between rounded-lg border border-border bg-surface-low/50 p-2.5 text-xs"
                >
                  <span>
                    {phaseLabel(r.action)} •{" "}
                    <span className="font-mono-tabular">
                      {truncateMiddle(r.hash, 6, 4)}
                    </span>
                  </span>
                  <StatusBadge status={r.status} />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Evidence & Full Staff Events */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Chứng cứ ({order.evidence.length}) & Nhật ký nhân sự ({order.history.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              {order.evidence.length === 0 ? (
                <p className="text-xs text-vpay-muted">Chưa có chứng cứ.</p>
              ) : (
                order.evidence.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
                        <span className="truncate">{ev.name}</span>
                      </div>
                      <div className="text-vpay-muted">
                        {getPartyRoleLabel(ev.actor, order)} •{" "}
                        {truncateMiddle(ev.hash, 8, 6)}
                      </div>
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
            </div>

            <div className="max-h-80 space-y-2 overflow-y-auto border-t border-border pt-4">
              {[...order.history].reverse().map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-lg border border-border bg-surface-low/40 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="secondary">{phaseLabel(ev.kind)}</Badge>
                      {ev.scope === "staff" && (
                        <Badge variant="outline">staff</Badge>
                      )}
                    </div>
                    <span className="font-mono-tabular text-[11px] text-vpay-muted">
                      {formatUnixTimestampVi(ev.at)}
                    </span>
                  </div>
                  <div className="mt-1 break-all font-mono-tabular text-[11px] text-vpay-muted">
                    {ev.actor ? truncateMiddle(ev.actor, 6, 4) : "system"} •{" "}
                    {ev.body}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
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
