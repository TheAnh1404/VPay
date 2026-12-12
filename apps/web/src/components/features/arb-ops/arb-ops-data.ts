"use client";

import { useCallback, useEffect, useState } from "react";
import { escrowService } from "@/services/escrow.service";
import {
  extractDecisionSummary,
  getErrorMessage,
  hasDeclinedCurrentRevision,
  isTerminalPhase,
  parseActivityBody,
} from "@/components/features/returns/dispute-flow-helpers";
import type {
  JuryVerdictSettlementPayload,
  LiveOpsDeal,
  LiveOrder,
} from "@/types/vpay";

export type ArbStageKey =
  | "PENDING_ACCEPT"
  | "EVIDENCE_WAIT"
  | "READY_TO_DECIDE"
  | "RETURN_FLOW"
  | "DECLINED"
  | "RESOLVED";

export interface ArbStageMeta {
  key: ArbStageKey;
  label: string;
  description: string;
  badgeVariant:
    | "warning"
    | "info"
    | "accent"
    | "emerald"
    | "destructive"
    | "secondary";
}

export const ARB_STAGES: ArbStageMeta[] = [
  {
    key: "PENDING_ACCEPT",
    label: "Chờ tiếp nhận",
    description: "Hồ sơ vừa được phân công, cần xác nhận AcceptAssignment.",
    badgeVariant: "warning",
  },
  {
    key: "EVIDENCE_WAIT",
    label: "Đang thu thập chứng cứ",
    description: "Đã gửi EvidenceRequest, đang chờ hai bên bổ sung.",
    badgeVariant: "info",
  },
  {
    key: "READY_TO_DECIDE",
    label: "Sẵn sàng phán quyết",
    description: "Đủ hồ sơ để lập dự thảo và ký lệnh decide trên Soroban.",
    badgeVariant: "accent",
  },
  {
    key: "RETURN_FLOW",
    label: "Đang hoàn hàng",
    description: "Đang theo dõi nghĩa vụ trả hàng (ReturnRequired / ReturnInspect).",
    badgeVariant: "secondary",
  },
  {
    key: "DECLINED",
    label: "Đã từ chối / Chờ chuyển",
    description: "Đã gửi DeclineAssignment, chờ Admin phân công lại.",
    badgeVariant: "destructive",
  },
  {
    key: "RESOLVED",
    label: "Đã quyết toán",
    description: "Đã tất toán on-chain (Released / Refunded / Split).",
    badgeVariant: "emerald",
  },
];

export function getArbStageMeta(stage: ArbStageKey): ArbStageMeta {
  return ARB_STAGES.find((s) => s.key === stage) ?? ARB_STAGES[0];
}

export interface LiveArbCaseRow {
  summary: LiveOpsDeal;
  order: LiveOrder | null;
  stage: ArbStageKey;
  urgencySeconds: number;
}

export function classifyArbStage(
  summary: LiveOpsDeal,
  order: LiveOrder | null,
  resolverAddress: string
): ArbStageKey {
  if (isTerminalPhase(summary.phase)) return "RESOLVED";
  if (order && hasDeclinedCurrentRevision(order, resolverAddress)) {
    return "DECLINED";
  }
  if (["ReturnRequired", "ReturnInspect"].includes(summary.phase)) {
    return "RETURN_FLOW";
  }
  if (!order) return "PENDING_ACCEPT";

  const hasAccepted = order.history.some(
    (h) => h.kind === "AcceptAssignment" && h.actor === resolverAddress
  );
  const hasDraft = order.history.some(
    (h) => h.kind === "DraftDecision" && h.actor === resolverAddress
  );
  const hasEvReq = order.history.some((h) => h.kind === "EvidenceRequest");

  if (!hasAccepted && !hasDraft) return "PENDING_ACCEPT";
  if (hasEvReq && !hasDraft) return "EVIDENCE_WAIT";
  return "READY_TO_DECIDE";
}

export function useArbitrationCases(resolverAddress: string, pollMs = 15000) {
  const [rows, setRows] = useState<LiveArbCaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const summaries = await escrowService.listCases();
      const orders = await Promise.all(
        summaries.map((c) => escrowService.getDeal(c.id).catch(() => null))
      );
      const nowSec = Math.floor(Date.now() / 1000);
      const combined: LiveArbCaseRow[] = summaries.map((summary, idx) => {
        const order = orders[idx];
        return {
          summary,
          order,
          stage: classifyArbStage(summary, order, resolverAddress),
          urgencySeconds: Math.max(0, (summary.reviewDue ?? summary.deadline) - nowSec),
        };
      });
      setRows(combined);
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, "Không thể tải danh sách hồ sơ phân xử."));
    } finally {
      setLoading(false);
    }
  }, [resolverAddress]);

  useEffect(() => {
    setLoading(true);
    void refresh();
    if (!pollMs || pollMs <= 0) return;
    const timer = setInterval(() => void refresh(), pollMs);
    return () => clearInterval(timer);
  }, [refresh, pollMs]);

  return { rows, loading, error, refresh };
}

export interface PendingJuryVerdict {
  caseId: string;
  winnerSide: "BUYER" | "SELLER";
  buyerVotes: number;
  sellerVotes: number;
  settlementAction: string;
  settlementStatus: string;
  isPendingOnchain: boolean;
  mode: "RELEASE_SELLER" | "REFUND_BUYER" | "SPLIT";
  buyerShare: string;
  needsReturn: boolean;
  returnFeePayer: "" | "buyer" | "seller";
  rationale: string;
}

function parseSettlementPayload(
  raw: JuryVerdictSettlementPayload | string | null | undefined
): JuryVerdictSettlementPayload | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object"
        ? (parsed as JuryVerdictSettlementPayload)
        : null;
    } catch {
      return null;
    }
  }
  return typeof raw === "object" ? raw : null;
}

/**
 * Extract an active/resolved Jury verdict attached to a deal (either directly via
 * `order.juryCase` / `order.settlementPayload` or via the `JuryVerdictResolved`
 * history event) and derive exact on-chain `decide` execution parameters.
 */
export function extractPendingJuryVerdict(
  order: LiveOrder,
  principalMinor: string
): PendingJuryVerdict | null {
  const jurySummary = order.juryCase ?? null;
  const verdictEvent = [...order.history]
    .reverse()
    .find((h) => h.kind === "JuryVerdictResolved");
  const eventBody = verdictEvent ? parseActivityBody(verdictEvent) : null;

  if (!jurySummary && !eventBody) return null;

  const caseId = String(
    jurySummary?.caseId ?? eventBody?.caseId ?? ""
  ).trim();
  const winnerRaw = String(
    jurySummary?.winnerSide ?? eventBody?.winnerSide ?? ""
  ).toUpperCase();
  if (!caseId || (winnerRaw !== "BUYER" && winnerRaw !== "SELLER")) {
    return null;
  }
  const winnerSide = winnerRaw as "BUYER" | "SELLER";
  const buyerVotes = Number(
    jurySummary?.buyerVotes ?? eventBody?.buyerVotes ?? 0
  );
  const sellerVotes = Number(
    jurySummary?.sellerVotes ?? eventBody?.sellerVotes ?? 0
  );
  const settlementAction = String(
    jurySummary?.settlementAction ?? eventBody?.settlementAction ?? ""
  );
  const settlementStatus = String(
    jurySummary?.settlementStatus ??
      eventBody?.settlementStatus ??
      "PENDING_ONCHAIN_EXECUTION"
  );

  const payload =
    parseSettlementPayload(jurySummary?.settlementPayload) ??
    parseSettlementPayload(order.settlementPayload) ??
    parseSettlementPayload(
      eventBody?.settlementPayload as
        | JuryVerdictSettlementPayload
        | string
        | undefined
    );

  const inDecidePhase = ["Disputed", "ReturnDisputed"].includes(order.phase);
  const isPendingOnchain =
    settlementStatus === "PENDING_ONCHAIN_EXECUTION" && inDecidePhase;

  let buyerShare: string;
  let needsReturn: boolean;
  if (payload && payload.buyerShare !== undefined && payload.buyerShare !== null) {
    buyerShare = String(payload.buyerShare);
    needsReturn = order.phase === "Disputed" && Boolean(payload.needsReturn);
  } else if (
    settlementAction === "RELEASE_TO_SELLER" ||
    (!settlementAction && winnerSide === "SELLER")
  ) {
    buyerShare = "0";
    needsReturn = false;
  } else if (
    settlementAction === "REFUND_TO_BUYER" ||
    order.phase === "ReturnDisputed"
  ) {
    buyerShare = principalMinor;
    needsReturn = false;
  } else {
    buyerShare = principalMinor;
    needsReturn = order.phase === "Disputed";
  }

  const mode: "RELEASE_SELLER" | "REFUND_BUYER" | "SPLIT" =
    buyerShare === "0"
      ? "RELEASE_SELLER"
      : buyerShare === principalMinor
        ? "REFUND_BUYER"
        : "SPLIT";

  const returnFeePayer =
    payload?.returnFeePayer === "buyer" || payload?.returnFeePayer === "seller"
      ? payload.returnFeePayer
      : "";

  const rationale =
    typeof payload?.rationale === "string" && payload.rationale.trim()
      ? payload.rationale.trim()
      : `Thực thi phán quyết Hội đồng 9 Thẩm phán (#${caseId}): ${
          winnerSide === "SELLER" ? "Người bán thắng" : "Người mua thắng"
        } (${buyerVotes}-${sellerVotes}).`;

  return {
    caseId,
    winnerSide,
    buyerVotes,
    sellerVotes,
    settlementAction,
    settlementStatus,
    isPendingOnchain,
    mode,
    buyerShare,
    needsReturn,
    returnFeePayer,
    rationale,
  };
}

export { extractDecisionSummary };
