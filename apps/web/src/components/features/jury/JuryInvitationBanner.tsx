"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  Gavel,
  Lock,
  ShieldCheck,
  Sparkles,
  XCircle,
  Loader2,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import type { JuryInvitationDTO } from "@/types/vpay";
import {
  formatUsdcMinor,
  getCountdownInfo,
  getJuryErrorMessage,
} from "@/components/features/jury/jury-helpers";

interface JuryInvitationBannerProps {
  invitations: JuryInvitationDTO[];
  onChanged: () => void;
}

export function JuryInvitationBanner({
  invitations,
  onChanged,
}: JuryInvitationBannerProps) {
  const router = useRouter();
  const [nowUnix, setNowUnix] = useState(() => Math.floor(Date.now() / 1000));
  const [selectedInvite, setSelectedInvite] =
    useState<JuryInvitationDTO | null>(null);
  const [submittingAction, setSubmittingAction] = useState<
    "accept" | "decline" | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (invitations.length === 0) return;
    const timer = window.setInterval(() => {
      setNowUnix(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [invitations.length]);

  if (invitations.length === 0) return null;

  const handleAccept = async (inv: JuryInvitationDTO) => {
    setActionError(null);
    setSubmittingAction("accept");
    try {
      await escrowService.jury.acceptInvitation(inv.caseId);
      setSelectedInvite(null);
      onChanged();
      router.push(VPAY_ROUTES.APP_JURY_CASE(inv.caseId));
    } catch (err) {
      setActionError(
        getJuryErrorMessage(
          err,
          "Không thể nhận vụ án này. Có thể lời mời đã hết hạn."
        )
      );
    } finally {
      setSubmittingAction(null);
    }
  };

  const handleDecline = async (inv: JuryInvitationDTO) => {
    setActionError(null);
    setSubmittingAction("decline");
    try {
      await escrowService.jury.declineInvitation(inv.caseId);
      setSelectedInvite(null);
      onChanged();
    } catch (err) {
      setActionError(
        getJuryErrorMessage(err, "Không thể từ chối lời mời lúc này.")
      );
    } finally {
      setSubmittingAction(null);
    }
  };

  return (
    <div className="space-y-3">
      {invitations.map((inv) => {
        const countdown = getCountdownInfo(inv.inviteExpiresAt, nowUnix);

        return (
          <Card
            key={inv.assignmentId}
            className="border-2 border-vpay-lime-container bg-gradient-to-r from-vpay-charcoal to-[#1e262e] text-white shadow-elevated"
          >
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="accent">
                    <Sparkles className="h-3.5 w-3.5" />
                    Lời mời xét xử ngẫu nhiên (Vòng #{inv.round})
                  </Badge>
                  <Badge
                    variant={countdown.expired ? "destructive" : "emerald"}
                    className="font-mono-tabular"
                  >
                    <Clock className="h-3 w-3" />
                    {countdown.expired
                      ? "Đã hết hạn phản hồi"
                      : `Còn ${countdown.label}`}
                  </Badge>
                </div>
                <span className="rounded-md bg-white/10 px-2.5 py-0.5 text-xs font-medium text-white/90">
                  {inv.category}
                </span>
              </div>
              <CardTitle className="mt-2 text-lg text-white">
                {inv.redactedTitle}
              </CardTitle>
              <CardDescription className="text-white/75">
                {inv.buyerAlias} vs {inv.sellerAlias} • Giá trị tranh chấp:{" "}
                <span className="font-semibold text-white">{inv.amountBand}</span>
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              <p className="line-clamp-2 text-sm text-white/85">
                {inv.redactedSummary}
              </p>

              <div className="grid gap-3 rounded-xl border border-white/10 bg-white/5 p-3 sm:grid-cols-2">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-white/65">
                    Cược on-chain khi bỏ phiếu
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 font-mono-tabular text-sm font-bold text-white">
                    <Lock className="h-3.5 w-3.5 text-vpay-lime" />
                    {formatUsdcMinor(inv.fixedStakeMinor || "20000000")}
                  </div>
                  <div className="mt-0.5 text-[11px] text-white/70">
                    Cược trực tiếp từ ví Varial lúc gửi phán quyết (không cần nạp sẵn)
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-white/65">
                    Thưởng dự kiến từ quỹ thưởng
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-sm font-bold text-vpay-lime">
                    +{formatUsdcMinor(inv.estimatedFeeRewardMinor)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-white/70">
                    Nhận lại gốc + thưởng từ{" "}
                    <code className="font-mono-tabular">slashed_pool + extra_fee_pool</code>{" "}
                    (bằng 0 nếu 9-0 không có quỹ phí)
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-white/80 hover:bg-white/10 hover:text-white"
                  disabled={submittingAction !== null}
                  onClick={() => {
                    setActionError(null);
                    setSelectedInvite(inv);
                  }}
                >
                  Xem tóm tắt ẩn danh
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="border-white/25 bg-transparent text-white hover:bg-white/10"
                  disabled={submittingAction !== null || countdown.expired}
                  onClick={() => void handleDecline(inv)}
                >
                  {submittingAction === "decline" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <XCircle className="h-4 w-4" />
                  )}
                  Từ chối
                </Button>
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  disabled={submittingAction !== null || countdown.expired}
                  onClick={() => void handleAccept(inv)}
                >
                  {submittingAction === "accept" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Gavel className="h-4 w-4" />
                  )}
                  Nhận án xét xử
                </Button>
              </div>
            </CardContent>
          </Card>
        );
      })}

      {/* Detail Modal for Invitation */}
      <Dialog
        open={selectedInvite !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedInvite(null);
        }}
      >
        <DialogContent className="max-w-lg">
          {selectedInvite && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2 pr-6">
                  <Badge variant="accent">Lời mời xét xử 9 Thẩm phán</Badge>
                  <Badge variant="outline">{selectedInvite.category}</Badge>
                </div>
                <DialogTitle className="mt-2">
                  {selectedInvite.redactedTitle}
                </DialogTitle>
                <DialogDescription>
                  Các bên đã được ẩn danh hoàn toàn ({selectedInvite.buyerAlias} vs{" "}
                  {selectedInvite.sellerAlias}). Bạn được chọn ngẫu nhiên và không có
                  xung đột lợi ích với giao dịch này.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 text-sm">
                <div className="rounded-lg border border-border bg-surface-low/60 p-3 leading-relaxed text-vpay-ink">
                  {selectedInvite.redactedSummary}
                </div>

                <div className="grid grid-cols-2 gap-3 rounded-lg border border-border p-3 text-xs">
                  <div>
                    <div className="text-vpay-muted">Cược khi bỏ phiếu</div>
                    <div className="mt-0.5 font-mono-tabular font-bold text-vpay-ink">
                      {formatUsdcMinor(selectedInvite.fixedStakeMinor || "20000000")}
                    </div>
                  </div>
                  <div>
                    <div className="text-vpay-muted">Thưởng quỹ dự kiến</div>
                    <div className="mt-0.5 font-mono-tabular font-bold text-vpay-emerald">
                      +{formatUsdcMinor(selectedInvite.estimatedFeeRewardMinor)}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2 rounded-lg border border-vpay-emerald/25 bg-vpay-emerald/5 p-3 text-xs text-vpay-emerald-deep">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
                  <span>
                    Không cần nạp ký quỹ trước: bạn chỉ ký ví Varial cược{" "}
                    <strong>2,00 USDC</strong> ngay lúc gửi phán quyết kín. Nếu
                    bỏ phiếu theo đa số công tâm, bạn nhận lại 2,00 USDC gốc +
                    phần thưởng chia từ{" "}
                    <code className="font-mono-tabular">slashed_pool + extra_fee_pool</code>{" "}
                    (bằng 0 nếu đồng thuận 9-0 khi chưa có quỹ phí bổ sung); nếu
                    bỏ phiếu ngược đa số hoặc bỏ ngang, khoản cược sẽ bị khấu trừ.
                  </span>
                </div>

                {actionError && (
                  <Alert variant="destructive">
                    <AlertDescription className="text-xs">
                      {actionError}
                    </AlertDescription>
                  </Alert>
                )}
              </div>

              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submittingAction !== null}
                  onClick={() => void handleDecline(selectedInvite)}
                >
                  Từ chối lời mời
                </Button>
                <Button
                  type="button"
                  variant="accent"
                  disabled={submittingAction !== null}
                  onClick={() => void handleAccept(selectedInvite)}
                >
                  {submittingAction === "accept" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  Nhận án xét xử
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
