"use client";

import { useCallback, useEffect, useState } from "react";
import { getDealPrincipalMinor } from "@/components/features/transactions/transaction-helpers";
import { ApiFailure, stellarService } from "@/services/stellar.service";
import { escrowService } from "@/services/escrow.service";
import type {
  EscrowPhase,
  LiveActivity,
  LiveOrder,
} from "@/types/vpay";

export const ACCEPTED_EVIDENCE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "application/pdf",
  "video/webm",
] as const;

export const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024; // 5 MiB

export const DISPUTE_ACTIVE_PHASES: readonly EscrowPhase[] = [
  "Disputed",
  "ReturnRequired",
  "ReturnInspect",
  "ReturnDisputed",
];

export const TERMINAL_PHASES: readonly EscrowPhase[] = [
  "Released",
  "Refunded",
  "Split",
  "Cancelled",
];

export function isTerminalPhase(phase: string): boolean {
  return (TERMINAL_PHASES as readonly string[]).includes(phase);
}

export function isDisputePhase(phase: string): boolean {
  return (DISPUTE_ACTIVE_PHASES as readonly string[]).includes(phase);
}

export function isFreshAuthError(err: unknown): boolean {
  return err instanceof ApiFailure && err.status === 401;
}

export function getErrorMessage(err: unknown, fallback = "Đã xảy ra lỗi."): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function parseActivityBody(
  activity: Pick<LiveActivity, "body">
): Record<string, unknown> {
  if (!activity.body) return {};
  try {
    const parsed = JSON.parse(activity.body);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function getPartyRoleLabel(
  actor: string,
  order: Pick<LiveOrder, "buyer" | "seller" | "assigned">
): string {
  if (!actor) return "Hệ thống VPay";
  if (actor === order.buyer) return "Người mua";
  if (actor === order.seller) return "Người bán";
  if (actor === order.assigned) return "Người phân xử";
  return "Hệ thống / Quản trị";
}

export function checkDisputeEligibility(
  order: LiveOrder,
  userAddress: string,
  nowSec = Math.floor(Date.now() / 1000)
): { eligible: boolean; reason?: string } {
  const isBuyer = order.buyer === userAddress;
  const isSeller = order.seller === userAddress;

  if (!isBuyer && !isSeller) {
    return {
      eligible: false,
      reason: "Chỉ Người mua hoặc Người bán của giao dịch này mới có thể mở khiếu nại.",
    };
  }

  const phase = order.phase;

  if (isTerminalPhase(phase)) {
    return {
      eligible: false,
      reason: "Giao dịch đã kết thúc trên sổ cái Stellar nên không thể mở khiếu nại.",
    };
  }

  if (["AwaitingBuyer", "Reserved", "Processing"].includes(phase)) {
    return {
      eligible: false,
      reason: "Giao dịch chưa được xác nhận ký quỹ on-chain (Funded).",
    };
  }

  if (["Disputed", "ReturnDisputed"].includes(phase)) {
    return {
      eligible: false,
      reason: "Giao dịch đang ở trạng thái tranh chấp và đã khóa quyết toán.",
    };
  }

  if (phase === "Inspecting" && order.deadline > 0 && nowSec >= order.deadline) {
    return {
      eligible: false,
      reason: "Đã hết thời hạn hậu kiểm để mở khiếu nại.",
    };
  }

  if (phase === "ReturnInspect") {
    if (!isSeller) {
      return {
        eligible: false,
        reason: "Ở giai đoạn kiểm tra hàng hoàn (ReturnInspect), chỉ Người bán có quyền mở khiếu nại thứ cấp.",
      };
    }
    if (order.deadline > 0 && nowSec >= order.deadline) {
      return {
        eligible: false,
        reason: "Đã hết thời hạn kiểm tra hàng hoàn để mở khiếu nại.",
      };
    }
    return { eligible: true };
  }

  if (phase === "ReturnRequired") {
    if (order.deadline > 0 && nowSec < order.deadline) {
      return {
        eligible: false,
        reason: "Chỉ có thể khiếu nại quá hạn trả hàng khi đã đến hoặc quá hạn ReturnRequired.",
      };
    }
    return { eligible: true };
  }

  if (["Funded", "CancelPending", "Shipped", "Inspecting"].includes(phase)) {
    return { eligible: true };
  }

  return {
    eligible: false,
    reason: `Trạng thái hiện tại (${phase}) không hỗ trợ mở khiếu nại mới.`,
  };
}

export function canUploadEvidence(
  order: LiveOrder,
  userAddress: string
): boolean {
  if (isTerminalPhase(order.phase)) return false;
  if (order.seller === userAddress) return true;
  if (order.buyer === userAddress && order.revision > 0) return true;
  return false;
}

export async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Không thể đọc tệp từ thiết bị."));
    reader.readAsDataURL(file);
  });
}

export interface ParsedDisputeNote {
  id: number;
  kind: string;
  actor: string;
  actorLabel: string;
  content: string;
  target?: "buyer" | "seller" | null;
  due?: number | null;
  revision?: number;
  at: number;
  scope: string;
}

export function extractDisputeNotes(order: LiveOrder): ParsedDisputeNote[] {
  const noteKinds = new Set([
    "Response",
    "InternalNote",
    "EvidenceRequest",
    "DraftDecision",
    "AcceptAssignment",
    "DeclineAssignment",
    "dispute",
  ]);

  return order.history
    .filter((h) => noteKinds.has(h.kind))
    .map((h) => {
      const body = parseActivityBody(h);
      const content =
        typeof body.content === "string"
          ? body.content
          : typeof body.reason === "string"
            ? `${body.reason}${typeof body.request === "string" && body.request ? ` — Yêu cầu: ${body.request}` : ""}`
            : h.body;

      return {
        id: h.id,
        kind: h.kind,
        actor: h.actor,
        actorLabel: getPartyRoleLabel(h.actor, order),
        content,
        target:
          body.target === "buyer" || body.target === "seller"
            ? body.target
            : null,
        due: typeof body.due === "number" ? body.due : null,
        revision: typeof body.revision === "number" ? body.revision : undefined,
        at: h.at,
        scope: h.scope,
      };
    });
}

export interface ParsedDecisionInfo {
  hasDecision: boolean;
  rationale: string;
  buyerShareStroops: string;
  sellerShareStroops: string;
  needsReturn: boolean;
  returnFeePayer?: "buyer" | "seller";
  decidedAt?: number;
  txHash?: string;
  draftNote?: string;
}

export function extractDecisionSummary(order: LiveOrder): ParsedDecisionInfo {
  const total = BigInt(getDealPrincipalMinor(order) || "0");

  // Look for DraftDecision or EscrowConfirmed / IntentCreated(decide) in history
  const draftEvent = [...order.history]
    .reverse()
    .find((h) => h.kind === "DraftDecision");
  const draftBody = draftEvent ? parseActivityBody(draftEvent) : {};

  const decideIntent = [...order.receipts]
    .reverse()
    .find((r) => r.action === "decide" && r.status === "Confirmed");
  const decideLedger = [...order.ledgerReceipts]
    .reverse()
    .find((r) =>
      ["ReturnRequired", "Released", "Refunded", "Split"].includes(r.phase)
    );

  const onChainDecision = [...order.history].reverse()
    .filter((event) => event.kind === "EscrowConfirmed")
    .map(parseActivityBody)
    .find((body) => typeof body.decisionHash === "string");
  const matchingPayload = [...order.history].reverse()
    .filter((event) => event.kind === "IntentConfirmed")
    .map(parseActivityBody)
    .find((body) => body.action === "decide" && (
      onChainDecision ? body.digest === onChainDecision.decisionHash : body.hash === decideIntent?.hash
    ));

  const confirmedWithDecision = [...order.history]
    .reverse()
    .find((h) => {
      const b = parseActivityBody(h);
      return (
        h.kind === "decide" ||
        (h.kind === "EscrowConfirmed" &&
          (typeof b.rationale === "string" || typeof b.buyerShare === "string"))
      );
    });

  const confirmedBody = matchingPayload ?? (confirmedWithDecision
    ? parseActivityBody(confirmedWithDecision)
    : {});

  const allocatedBuyer = order.financial.allocatedBuyerMinor ?? order.financial.paidBuyerStroops;
  const allocatedSeller = order.financial.allocatedSellerMinor ?? order.financial.paidSellerStroops;
  const expectedSeller = BigInt(order.financial.expectedSellerStroops || "0");

  let buyerShareStroops = "0";
  let sellerShareStroops = total.toString();

  if (["Released", "Refunded", "Split"].includes(order.phase)) {
    buyerShareStroops = allocatedBuyer;
    sellerShareStroops = allocatedSeller;
  } else if (["ReturnRequired", "ReturnInspect", "ReturnDisputed"].includes(order.phase)) {
    const impliedBuyer = total > expectedSeller ? total - expectedSeller : 0n;
    buyerShareStroops =
      typeof confirmedBody.buyerShare === "string"
        ? confirmedBody.buyerShare
        : impliedBuyer.toString();
    const buyer = BigInt(buyerShareStroops || "0");
    sellerShareStroops = (total > buyer ? total - buyer : 0n).toString();
  } else if (typeof confirmedBody.buyerShare === "string") {
    buyerShareStroops = confirmedBody.buyerShare;
    const buyer = BigInt(buyerShareStroops || "0");
    sellerShareStroops = (total > buyer ? total - buyer : 0n).toString();
  }

  const hasDecision =
    ["ReturnRequired", "ReturnInspect", "ReturnDisputed", "Released", "Refunded", "Split"].includes(
      order.phase
    ) || Boolean(decideIntent);

  const rationale =
    (typeof confirmedBody.rationale === "string" && confirmedBody.rationale) ||
    (typeof draftBody.content === "string" && draftBody.content) ||
    "";

  const needsReturn =
    typeof confirmedBody.needsReturn === "boolean"
      ? confirmedBody.needsReturn
      : ["ReturnRequired", "ReturnInspect", "ReturnDisputed"].includes(
          order.phase
        );

  return {
    hasDecision,
    rationale,
    buyerShareStroops,
    sellerShareStroops,
    needsReturn,
    returnFeePayer: matchingPayload?.needsReturn &&
      (matchingPayload.returnFeePayer === "buyer" || matchingPayload.returnFeePayer === "seller")
      ? matchingPayload.returnFeePayer
      : undefined,
    decidedAt: decideLedger?.at ?? decideIntent?.created,
    txHash: typeof matchingPayload?.hash === "string" ? matchingPayload.hash : decideLedger?.hash ?? decideIntent?.hash,
    draftNote:
      typeof draftBody.content === "string" ? draftBody.content : undefined,
  };
}

export function hasDeclinedCurrentRevision(
  order: LiveOrder,
  resolverAddress: string
): boolean {
  return order.history.some((e) => {
    if (e.kind !== "DeclineAssignment" || e.actor !== resolverAddress) {
      return false;
    }
    const b = parseActivityBody(e);
    return b.revision === order.revision;
  });
}

export function getExplorerTxHref(hash?: string): string | undefined {
  return hash ? stellarService.getExplorerTxUrl(hash, "TESTNET") : undefined;
}

export function useLiveOrder(dealId: string, pollMs = 12000) {
  const [order, setOrder] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [reconciling, setReconciling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await escrowService.getDeal(dealId);
      setOrder(data);
      setError(null);
      setErrorStatus(null);
    } catch (err) {
      setError(getErrorMessage(err, "Không tải được thông tin giao dịch."));
      setErrorStatus(err instanceof ApiFailure ? err.status : null);
    } finally {
      setLoading(false);
    }
  }, [dealId]);

  const reconcile = useCallback(async () => {
    setReconciling(true);
    try {
      const data = await escrowService.reconcileDeal(dealId);
      setOrder(data);
      setError(null);
      setErrorStatus(null);
      return data;
    } catch (err) {
      setError(getErrorMessage(err, "Không thể đối soát với Stellar Testnet."));
      setErrorStatus(err instanceof ApiFailure ? err.status : null);
      throw err;
    } finally {
      setReconciling(false);
    }
  }, [dealId]);

  useEffect(() => {
    setLoading(true);
    void refresh();
    if (!pollMs || pollMs <= 0) return;
    const timer = setInterval(() => {
      void refresh();
    }, pollMs);
    return () => clearInterval(timer);
  }, [refresh, pollMs]);

  return {
    order,
    loading,
    reconciling,
    error,
    errorStatus,
    refresh,
    reconcile,
  };
}
