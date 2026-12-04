"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getDealAsset } from "@/components/features/transactions/transaction-helpers";
import { formatAssetFromBaseUnits, formatUnixTimestampVi, parseAssetToBaseUnits } from "@/lib/formatters";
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
  ACCEPTED: "Hai bên đã đồng ý",
  DECLINED: "Đã từ chối",
  WITHDRAWN: "Đã rút",
  EXPIRED: "Đã hết hạn",
};

export function useSettlementProposals({ id, revision }: Pick<LiveOrder, "id" | "revision">) {
  const [result, setResult] = useState<{ enabled: boolean; proposals: Proposal[] }>();
  const [error, setError] = useState("");
  const endpoint = `transactions/${encodeURIComponent(id)}/settlement-proposals`;
  const refresh = useCallback(async () => {
    try {
      setResult(await api<{ enabled: boolean; proposals: Proposal[] }>(endpoint));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chưa tải được phương án thỏa thuận.");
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

export function SettlementProposals({ order, wallet }: { order: LiveOrder; wallet?: string }) {
  const { result, endpoint, refresh, error } = useSettlementProposals(order);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [requiresReturn, setRequiresReturn] = useState(false);

  if (!result?.enabled && !result?.proposals.length) return null;
  const active = result.proposals.find((proposal) => proposal.revision === order.revision &&
    (proposal.state === "ACCEPTED" || (proposal.state === "PENDING" && Date.now() < proposal.expires * 1000)));
  const actionable = result.enabled && wallet && ["Disputed", "ReturnDisputed"].includes(order.phase);
  const asset = getDealAsset(order);

  async function respond(proposal: Proposal, action: "accept" | "decline" | "withdraw") {
    setBusy(true);
    setMessage("");
    try {
      await api(`${endpoint}/${encodeURIComponent(proposal.id)}`, { action, walletAddress: wallet });
      await refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Chưa gửi được phản hồi.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const input = String(fields.get("buyerAmount") ?? "").trim();
      const buyerShare = /^0(?:[.,]0+)?$/.test(input) ? "0" : parseAssetToBaseUnits(input, asset);
      await api(endpoint, {
        buyerShare,
        revision: order.revision,
        needsReturn: fields.has("needsReturn"),
        returnFeePayer: fields.get("returnFeePayer") || undefined,
        rationale: fields.get("rationale"),
        walletAddress: wallet,
      });
      await refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Chưa gửi được phương án.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Thỏa thuận giữa hai bên</CardTitle>
        <CardDescription>Người phân xử được phân công kiểm tra và ký kết luận trên Stellar.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {(message || error) && <Alert variant="destructive"><AlertDescription>{message || error}</AlertDescription></Alert>}
        {actionable && !active && (
          <form className="space-y-3" onSubmit={(event) => void submit(event)}>
            <div className="space-y-1"><Label htmlFor="proposal-share">Khoản hoàn cho Buyer ({asset})</Label>
              <Input id="proposal-share" name="buyerAmount" inputMode="decimal" maxLength={40} required />
            </div>
            {order.phase === "Disputed" && (
              <label className="flex gap-2 text-sm">
                <input type="checkbox" name="needsReturn" checked={requiresReturn} onChange={(event) => setRequiresReturn(event.target.checked)} />
                Yêu cầu trả hàng trước khi hoàn tiền
              </label>
            )}
            {order.phase === "Disputed" && requiresReturn && (
              <div className="space-y-1">
                <Label htmlFor="proposal-fee">Bên chịu phí vận chuyển hàng hoàn</Label>
                <select id="proposal-fee" name="returnFeePayer" className="block w-full rounded-lg border border-input bg-background p-2 text-sm">
                  <option value="">Theo điều khoản đã cam kết</option>
                  <option value="buyer">Người mua</option>
                  <option value="seller">Người bán</option>
                </select>
              </div>
            )}
            <div className="space-y-1"><Label htmlFor="proposal-terms">Nội dung thỏa thuận</Label>
              <Textarea id="proposal-terms" name="rationale" maxLength={1500} required />
            </div>
            <Button type="submit" size="sm" disabled={busy}>Gửi phương án</Button>
          </form>
        )}
        {result.proposals.map((proposal) => (
          <div key={proposal.id} className="space-y-2 rounded-lg border border-border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{statusLabels[proposal.state]}</Badge>
              <span className="text-vpay-muted">{proposal.proposer === order.seller ? "Người bán đề xuất" : "Người mua đề xuất"} · hồ sơ v{proposal.revision}</span>
            </div>
            <p>Hoàn Buyer {formatAssetFromBaseUnits(proposal.buyer_share, asset, { showUnit: true })} · {proposal.needs_return ? "Có trả hàng" : "Hoàn theo phân bổ"}</p>
            {proposal.return_fee_payer && <p>{proposal.return_fee_payer === "buyer" ? "Người mua" : "Người bán"} chịu phí gửi hàng hoàn.</p>}
            <p className="whitespace-pre-wrap break-words">{proposal.rationale}</p>
            {proposal.state === "PENDING" && <p className="text-xs text-vpay-muted">Phản hồi trước {formatUnixTimestampVi(proposal.expires)}</p>}
            {actionable && active?.id === proposal.id && proposal.state === "PENDING" && (
              <div className="flex flex-wrap gap-2">
                {proposal.proposer === wallet ? (
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void respond(proposal, "withdraw")}>Rút đề xuất</Button>
                ) : (
                  <>
                    <Button type="button" size="sm" disabled={busy} onClick={() => void respond(proposal, "accept")}>Đồng ý phương án</Button>
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void respond(proposal, "decline")}>Từ chối</Button>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
