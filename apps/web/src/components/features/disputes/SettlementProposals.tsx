"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { PayoutSplitSummary } from "@/components/shared/PayoutSplitSummary";
import {
  getDealAsset,
  getDealPrincipalMinor,
} from "@/components/features/transactions/transaction-helpers";
import { getDealFxParams } from "@/components/features/returns/dispute-flow-helpers";
import { errorMessage } from "@/lib/errors";
import {
  formatAssetFromBaseUnits,
  formatBaseUnitsInput,
  formatUnixTimestampVi,
  parseAssetToBaseUnits,
} from "@/lib/formatters";
import { TERMS } from "@/lib/terminology";
import { api } from "@/services/stellar.service";
import type { LiveOrder } from "@/types/vpay";

interface Proposal {
  id: string;
  revision: number;
  proposer: string;
  buyer_share: string;
  needs_return: number;
  return_fee_payer: "buyer" | "seller" | null;
  rationale: string;
  state: "PENDING" | "ACCEPTED" | "DECLINED" | "WITHDRAWN" | "EXPIRED";
  expires: number;
}

const statusLabels: Record<Proposal["state"], string> = {
  PENDING: "Chờ bên kia phản hồi",
  ACCEPTED: "Hai bên đã đồng ý (chờ Trọng tài viên ký thực thi)",
  DECLINED: "Đã từ chối",
  WITHDRAWN: "Đã rút",
  EXPIRED: "Đã hết hạn",
};

const QUICK_PERCENTAGES = [0, 25, 50, 75, 100] as const;

export function useSettlementProposals({
  id,
  revision,
}: Pick<LiveOrder, "id" | "revision">) {
  const [result, setResult] = useState<{
    enabled: boolean;
    proposals: Proposal[];
  }>();
  const [error, setError] = useState("");
  const endpoint = `transactions/${encodeURIComponent(id)}/settlement-proposals`;
  const refresh = useCallback(async () => {
    try {
      setResult(
        await api<{ enabled: boolean; proposals: Proposal[] }>(endpoint)
      );
      setError("");
    } catch (cause) {
      setError(
        errorMessage(cause, "Chưa tải được danh sách phương án thỏa thuận.")
      );
    }
  }, [endpoint]);
  useEffect(() => {
    if (revision < 0) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 15000);
    return () => clearInterval(timer);
  }, [revision, refresh]);
  return { result, endpoint, refresh, error };
}

export function SettlementProposals({
  order,
  wallet,
}: {
  order: LiveOrder;
  wallet?: string;
}) {
  const { pushToast } = useToast();
  const { result, endpoint, refresh, error } = useSettlementProposals(order);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [fieldError, setFieldError] = useState("");

  // Controlled form state so we can compute live seller share, presets, and reset cleanly
  const [buyerAmountInput, setBuyerAmountInput] = useState("");
  const [requiresReturn, setRequiresReturn] = useState(false);
  const [returnFeePayer, setReturnFeePayer] = useState<"" | "buyer" | "seller">(
    ""
  );
  const [rationale, setRationale] = useState("");

  const [pendingAction, setPendingAction] = useState<{
    proposal: Proposal;
    action: "accept" | "decline" | "withdraw";
  } | null>(null);
  const [dialogError, setDialogError] = useState("");

  const asset = getDealAsset(order);
  const principalStr = getDealPrincipalMinor(order);
  const principalBig = useMemo(() => {
    try {
      return BigInt(principalStr || "0");
    } catch {
      return 0n;
    }
  }, [principalStr]);
  const fx = useMemo(() => getDealFxParams(order), [order]);

  const parsedInput = useMemo(() => {
    const trimmed = buyerAmountInput.trim();
    if (!trimmed) {
      return { baseUnits: "0", valid: false, error: "" };
    }
    if (/^0(?:[.,]0+)?$/.test(trimmed)) {
      return { baseUnits: "0", valid: true, error: "" };
    }
    try {
      const units = parseAssetToBaseUnits(trimmed, asset);
      const unitsBig = BigInt(units);
      if (unitsBig > principalBig) {
        return {
          baseUnits: principalStr,
          valid: false,
          error: `Số tiền hoàn cho Người mua không được vượt quá ${formatAssetFromBaseUnits(
            principalStr,
            asset,
            { showUnit: true }
          )}.`,
        };
      }
      return { baseUnits: units, valid: true, error: "" };
    } catch (err) {
      return {
        baseUnits: "0",
        valid: false,
        error: errorMessage(err, `Nhập số ${asset} hợp lệ.`),
      };
    }
  }, [buyerAmountInput, asset, principalBig, principalStr]);

  // Check error BEFORE returning null so load failures are always visible
  if (error && !result) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Thỏa thuận giữa hai bên</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9"
            onClick={() => void refresh()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Thử lại
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!result?.enabled && !result?.proposals.length) return null;

  const proposals = result?.proposals ?? [];
  const active = proposals.find(
    (proposal) =>
      proposal.revision === order.revision &&
      (proposal.state === "ACCEPTED" ||
        (proposal.state === "PENDING" && Date.now() < proposal.expires * 1000))
  );
  const actionable = Boolean(
    result?.enabled &&
      wallet &&
      ["Disputed", "ReturnDisputed"].includes(order.phase)
  );

  function applyPercentPreset(pct: number) {
    setFieldError("");
    setMessage("");
    const share = (principalBig * BigInt(pct)) / 100n;
    setBuyerAmountInput(formatBaseUnitsInput(share));
  }

  async function executeProposalAction() {
    if (!pendingAction) return;
    const { proposal, action } = pendingAction;
    setBusy(true);
    setMessage("");
    setDialogError("");
    try {
      await api(`${endpoint}/${encodeURIComponent(proposal.id)}`, {
        action,
        walletAddress: wallet,
      });
      await refresh();
      setPendingAction(null);
      pushToast({
        tone: "emerald",
        title:
          action === "accept"
            ? "Đã đồng ý phương án thỏa thuận"
            : action === "decline"
              ? "Đã từ chối phương án"
              : "Đã rút phương án đề xuất",
        description:
          action === "accept"
            ? `${TERMS.ARBITRATOR} được phân công sẽ kiểm tra và ký thực thi trên Stellar.`
            : undefined,
      });
    } catch (cause) {
      setDialogError(errorMessage(cause, "Chưa gửi được phản hồi."));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setFieldError("");

    if (!parsedInput.valid) {
      setFieldError(
        parsedInput.error || `Vui lòng nhập số ${asset} hợp lệ cho Người mua.`
      );
      return;
    }
    const trimmedRationale = rationale.trim();
    if (!trimmedRationale) {
      setMessage("Vui lòng nhập nội dung thỏa thuận.");
      return;
    }

    setBusy(true);
    try {
      await api(endpoint, {
        buyerShare: parsedInput.baseUnits,
        revision: order.revision,
        needsReturn: order.phase === "Disputed" && requiresReturn,
        returnFeePayer:
          order.phase === "Disputed" && requiresReturn && returnFeePayer
            ? returnFeePayer
            : undefined,
        rationale: trimmedRationale,
        walletAddress: wallet,
      });
      // Reset form cleanly
      setBuyerAmountInput("");
      setRequiresReturn(false);
      setReturnFeePayer("");
      setRationale("");
      setFieldError("");
      await refresh();
      pushToast({
        tone: "emerald",
        title: "Đã gửi phương án thỏa thuận",
        description: "Bên còn lại có thể xem và phản hồi trực tiếp tại hồ sơ.",
      });
    } catch (cause) {
      setMessage(errorMessage(cause, "Chưa gửi được phương án."));
    } finally {
      setBusy(false);
    }
  }

  const confirmMeta = pendingAction
    ? pendingAction.action === "accept"
      ? {
          title: "Xác nhận đồng ý phương án thỏa thuận",
          description: `Sau khi bạn đồng ý, phương án này vẫn cần ${TERMS.ARBITRATOR} kiểm tra và ký thực thi trên sổ cái Stellar trước khi tiền được phân bổ.`,
          tone: "financial" as const,
          confirmLabel: "Đồng ý phương án",
        }
      : pendingAction.action === "decline"
        ? {
            title: "Từ chối phương án thỏa thuận",
            description:
              "Sau khi từ chối, bên còn lại có thể gửi đề xuất mới hoặc chờ Trọng tài viên phân xử.",
            tone: "destructive" as const,
            confirmLabel: "Xác nhận từ chối",
          }
        : {
            title: "Rút lại phương án đã đề xuất",
            description:
              "Phương án này sẽ chuyển sang trạng thái Đã rút và bạn có thể tạo đề xuất khác.",
            tone: "default" as const,
            confirmLabel: "Rút đề xuất",
          }
    : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Thỏa thuận giữa hai bên</CardTitle>
        <CardDescription>
          Hai bên có thể đề xuất tỷ lệ {TERMS.SPLIT.toLowerCase()} trực tiếp. Sau khi hai bên đồng ý,{" "}
          {TERMS.ARBITRATOR} được phân công sẽ kiểm tra và ký thực thi kết luận trên Stellar.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {(message || error) && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="text-xs">
              {message || error}
            </AlertDescription>
          </Alert>
        )}

        {active?.state === "ACCEPTED" && (
          <Alert variant="emerald">
            <CheckCircle2 className="h-4 w-4" />
            <AlertTitle>Hai bên đã đồng ý phương án thỏa thuận</AlertTitle>
            <AlertDescription className="text-xs">
              Thỏa thuận chưa tự động chuyển tiền ngay — đang chờ{" "}
              <strong>{TERMS.ARBITRATOR}</strong> kiểm tra điều kiện và ký xác
              nhận thực thi trên Stellar.
            </AlertDescription>
          </Alert>
        )}

        {actionable && !active && (
          <form className="space-y-4" onSubmit={(event) => void submit(event)}>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="proposal-share">
                  Khoản {TERMS.REFUND.toLowerCase()} cho Người mua ({asset})
                </Label>
                <span className="font-mono-tabular text-xs text-vpay-muted">
                  Tối đa:{" "}
                  {formatAssetFromBaseUnits(principalStr, asset, {
                    showUnit: true,
                  })}
                </span>
              </div>

              <Input
                id="proposal-share"
                name="buyerAmount"
                inputMode="decimal"
                maxLength={40}
                value={buyerAmountInput}
                onChange={(e) => {
                  setBuyerAmountInput(e.target.value);
                  setFieldError("");
                }}
                placeholder={`0 - ${formatBaseUnitsInput(principalStr)}`}
                aria-invalid={Boolean(fieldError || parsedInput.error)}
                required
              />

              {/* Quick % Presets */}
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Chọn nhanh tỷ lệ hoàn cho Người mua"
              >
                <span className="text-xs text-vpay-muted">Chọn nhanh:</span>
                {QUICK_PERCENTAGES.map((pct) => {
                  const presetUnits = (principalBig * BigInt(pct)) / 100n;
                  const isActive =
                    parsedInput.valid &&
                    parsedInput.baseUnits === presetUnits.toString();
                  return (
                    <Button
                      key={pct}
                      type="button"
                      size="sm"
                      variant={isActive ? "default" : "outline"}
                      aria-pressed={isActive}
                      onClick={() => applyPercentPreset(pct)}
                      className="min-h-9 px-2.5 font-mono-tabular text-xs"
                    >
                      {pct}%
                    </Button>
                  );
                })}
              </div>

              {(fieldError || parsedInput.error) && (
                <p className="text-xs font-medium text-vpay-danger" role="alert">
                  {fieldError || parsedInput.error}
                </p>
              )}
            </div>

            {parsedInput.valid && (
              <PayoutSplitSummary
                asset={asset}
                totalBaseUnits={principalStr}
                buyerBaseUnits={parsedInput.baseUnits}
                fxRateNum={fx.fxRateNum}
                fxRateDen={fx.fxRateDen}
                vndTotal={fx.vndTotal}
                needsReturn={order.phase === "Disputed" ? requiresReturn : false}
              />
            )}

            {order.phase === "Disputed" && (
              <label
                htmlFor="proposal-needs-return"
                className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-vpay-ink"
              >
                <input
                  id="proposal-needs-return"
                  type="checkbox"
                  name="needsReturn"
                  checked={requiresReturn}
                  onChange={(event) => setRequiresReturn(event.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                <span>Yêu cầu trả hàng trước khi {TERMS.REFUND.toLowerCase()}</span>
              </label>
            )}

            {order.phase === "Disputed" && requiresReturn && (
              <div className="space-y-1.5">
                <Label htmlFor="proposal-fee">
                  Bên chịu phí vận chuyển hàng hoàn
                </Label>
                <select
                  id="proposal-fee"
                  name="returnFeePayer"
                  value={returnFeePayer}
                  onChange={(e) =>
                    setReturnFeePayer(
                      e.target.value as "" | "buyer" | "seller"
                    )
                  }
                  className="block min-h-9 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">Theo điều khoản đã cam kết</option>
                  <option value="buyer">Người mua</option>
                  <option value="seller">Người bán</option>
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="proposal-terms">Nội dung thỏa thuận</Label>
              <Textarea
                id="proposal-terms"
                name="rationale"
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                maxLength={1500}
                placeholder="Ghi rõ lý do, thỏa thuận khấu trừ hoặc điều kiện trả hàng giữa hai bên..."
                required
              />
            </div>

            <Button
              type="submit"
              size="sm"
              className="min-h-9"
              disabled={busy || Boolean(parsedInput.error)}
            >
              {busy ? "Đang gửi..." : "Gửi phương án"}
            </Button>
          </form>
        )}

        {proposals.map((proposal) => (
          <div
            key={proposal.id}
            className="space-y-3 rounded-xl border border-border bg-surface-lowest p-3.5 text-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={
                    proposal.state === "ACCEPTED"
                      ? "emerald"
                      : proposal.state === "PENDING"
                        ? "warning"
                        : "outline"
                  }
                >
                  {statusLabels[proposal.state]}
                </Badge>
                <span className="text-xs text-vpay-muted">
                  {proposal.proposer === order.seller
                    ? "Người bán đề xuất"
                    : "Người mua đề xuất"}{" "}
                  · Phiên bản #{proposal.revision}
                </span>
              </div>
              {proposal.state === "PENDING" && (
                <span className="text-xs text-vpay-muted">
                  Hạn phản hồi: {formatUnixTimestampVi(proposal.expires)}
                </span>
              )}
            </div>

            <PayoutSplitSummary
              asset={asset}
              totalBaseUnits={principalStr}
              buyerBaseUnits={proposal.buyer_share}
              fxRateNum={fx.fxRateNum}
              fxRateDen={fx.fxRateDen}
              vndTotal={fx.vndTotal}
              needsReturn={Boolean(proposal.needs_return)}
            />

            {proposal.return_fee_payer && (
              <p className="text-xs font-medium text-vpay-ink">
                Phí gửi hàng hoàn:{" "}
                {proposal.return_fee_payer === "buyer"
                  ? "Người mua chịu"
                  : "Người bán chịu"}
                .
              </p>
            )}

            <p className="whitespace-pre-wrap break-words text-sm text-vpay-ink">
              {proposal.rationale}
            </p>

            {actionable &&
              active?.id === proposal.id &&
              proposal.state === "PENDING" && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {proposal.proposer === wallet ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-9"
                      disabled={busy}
                      onClick={() => {
                        setDialogError("");
                        setPendingAction({ proposal, action: "withdraw" });
                      }}
                    >
                      Rút đề xuất
                    </Button>
                  ) : (
                    <>
                      <Button
                        type="button"
                        variant="accent"
                        size="sm"
                        className="min-h-9"
                        disabled={busy}
                        onClick={() => {
                          setDialogError("");
                          setPendingAction({ proposal, action: "accept" });
                        }}
                      >
                        Đồng ý phương án
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-9"
                        disabled={busy}
                        onClick={() => {
                          setDialogError("");
                          setPendingAction({ proposal, action: "decline" });
                        }}
                      >
                        Từ chối
                      </Button>
                    </>
                  )}
                </div>
              )}
          </div>
        ))}
      </CardContent>

      <ConfirmActionDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setPendingAction(null);
            setDialogError("");
          }
        }}
        title={confirmMeta?.title ?? ""}
        description={confirmMeta?.description}
        tone={confirmMeta?.tone ?? "default"}
        confirmLabel={confirmMeta?.confirmLabel ?? "Xác nhận"}
        busy={busy}
        onConfirm={executeProposalAction}
      >
        {pendingAction && (
          <div className="space-y-3">
            <PayoutSplitSummary
              asset={asset}
              totalBaseUnits={principalStr}
              buyerBaseUnits={pendingAction.proposal.buyer_share}
              fxRateNum={fx.fxRateNum}
              fxRateDen={fx.fxRateDen}
              vndTotal={fx.vndTotal}
              needsReturn={Boolean(pendingAction.proposal.needs_return)}
            />
            {pendingAction.proposal.return_fee_payer && (
              <p className="text-xs text-vpay-ink">
                Phí gửi hàng hoàn:{" "}
                <strong>
                  {pendingAction.proposal.return_fee_payer === "buyer"
                    ? "Người mua"
                    : "Người bán"}
                </strong>
              </p>
            )}
            <p className="whitespace-pre-wrap break-words text-xs text-vpay-muted">
              {pendingAction.proposal.rationale}
            </p>
            {dialogError && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription className="text-xs">
                  {dialogError}
                </AlertDescription>
              </Alert>
            )}
          </div>
        )}
      </ConfirmActionDialog>
    </Card>
  );
}
