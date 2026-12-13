"use client";

import { useCallback, useEffect, useState } from "react";
import { escrowService } from "@/services/escrow.service";
import {
  extractDecisionSummary,
  hasDeclinedCurrentRevision,
  isTerminalPhase,
  parseActivityBody,
} from "@/components/features/returns/dispute-flow-helpers";
import { errorMessage } from "@/lib/errors";
import {
  computeVndFromBaseUnits,
  formatAssetFromBaseUnits,
  formatBaseUnitsInput,
  getUnixCountdownParts,
  parseAssetToBaseUnits,
} from "@/lib/formatters";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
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
    description: "Hồ sơ vừa được phân công, cần xác nhận tiếp nhận thụ lý.",
    badgeVariant: "warning",
  },
  {
    key: "EVIDENCE_WAIT",
    label: "Đang thu thập chứng cứ",
    description: "Đã gửi yêu cầu bổ sung, đang chờ hai bên nộp thêm tài liệu.",
    badgeVariant: "info",
  },
  {
    key: "READY_TO_DECIDE",
    label: "Sẵn sàng phán quyết",
    description: "Đủ hồ sơ để mô phỏng phân bổ và ký phán quyết trên Soroban.",
    badgeVariant: "accent",
  },
  {
    key: "RETURN_FLOW",
    label: "Đang hoàn hàng",
    description: "Đang theo dõi nghĩa vụ hoàn trả và kiểm tra hàng hoàn.",
    badgeVariant: "secondary",
  },
  {
    key: "DECLINED",
    label: "Đã từ chối / Chờ chuyển",
    description: "Đã từ chối phân công, chờ Quản trị viên phân công lại.",
    badgeVariant: "destructive",
  },
  {
    key: "RESOLVED",
    label: "Đã quyết toán",
    description: "Đã tất toán trên sổ cái Stellar (Giải ngân / Hoàn tiền / Chia tiền).",
    badgeVariant: "emerald",
  },
];

export function getArbStageMeta(stage: ArbStageKey): ArbStageMeta {
  return ARB_STAGES.find((s) => s.key === stage) ?? ARB_STAGES[0];
}

export type SlaUrgencyLevel = "expired" | "critical" | "warning" | "normal" | "none";

export interface SlaUrgencyMeta {
  level: SlaUrgencyLevel;
  dueUnix: number;
  remainingSec: number;
  countdownLabel: string;
  shortLabel: string;
}

export function getSlaUrgency(
  dueUnix: number,
  nowSec = Math.floor(Date.now() / 1000)
): SlaUrgencyMeta {
  if (!dueUnix || dueUnix <= 0) {
    return {
      level: "none",
      dueUnix: 0,
      remainingSec: Number.MAX_SAFE_INTEGER,
      countdownLabel: "Chưa đặt hạn",
      shortLabel: "Chưa đặt hạn",
    };
  }
  const remainingSec = dueUnix - nowSec;
  const parts = getUnixCountdownParts(dueUnix);
  if (remainingSec <= 0 || parts.expired) {
    return {
      level: "expired",
      dueUnix,
      remainingSec,
      countdownLabel: "Đã quá hạn SLA",
      shortLabel: "Quá hạn SLA",
    };
  }
  if (remainingSec <= 2 * 3600) {
    return {
      level: "critical",
      dueUnix,
      remainingSec,
      countdownLabel: `Còn ${parts.label}`,
      shortLabel: "Khẩn (< 2 giờ)",
    };
  }
  if (remainingSec <= 12 * 3600) {
    return {
      level: "warning",
      dueUnix,
      remainingSec,
      countdownLabel: `Còn ${parts.label}`,
      shortLabel: "Sắp đến hạn",
    };
  }
  return {
    level: "normal",
    dueUnix,
    remainingSec,
    countdownLabel: `Còn ${parts.label}`,
    shortLabel: "Trong hạn",
  };
}

export interface ArbCaseLoadError {
  id: string;
  message: string;
}

export interface LiveArbCaseRow {
  summary: LiveOpsDeal;
  order: LiveOrder | null;
  loadError: string | null;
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
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partialErrors, setPartialErrors] = useState<ArbCaseLoadError[]>([]);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const summaries = await escrowService.listCases();
      const settled = await Promise.allSettled(
        summaries.map((c) => escrowService.getDeal(c.id))
      );
      const nextPartialErrors: ArbCaseLoadError[] = [];
      const nowSec = Math.floor(Date.now() / 1000);
      const combined: LiveArbCaseRow[] = summaries.map((summary, idx) => {
        const result = settled[idx];
        const order = result.status === "fulfilled" ? result.value : null;
        const loadError =
          result.status === "rejected"
            ? errorMessage(
                result.reason,
                "Không thể tải chi tiết hồ sơ giao dịch."
              )
            : null;
        if (loadError) {
          nextPartialErrors.push({ id: summary.id, message: loadError });
        }
        return {
          summary,
          order,
          loadError,
          stage: classifyArbStage(summary, order, resolverAddress),
          urgencySeconds: Math.max(
            0,
            (summary.reviewDue ?? summary.deadline) - nowSec
          ),
        };
      });
      setRows(combined);
      setPartialErrors(nextPartialErrors);
      setLastUpdatedAt(Math.floor(Date.now() / 1000));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Không thể tải danh sách hồ sơ phân xử."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [resolverAddress]);

  useEffect(() => {
    setLoading(true);
    void refresh();
    if (!pollMs || pollMs <= 0) return;
    const timer = setInterval(() => void refresh(), pollMs);
    return () => clearInterval(timer);
  }, [refresh, pollMs]);

  return { rows, loading, refreshing, error, partialErrors, lastUpdatedAt, refresh };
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
      : `Thực thi phán quyết Hội đồng Cộng đồng (#${caseId}): ${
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

export interface ParsedDraftDecision {
  id: number;
  actor: string;
  at: number;
  mode: "RELEASE_SELLER" | "REFUND_BUYER" | "SPLIT" | null;
  buyerShare: string | null;
  customBuyerInput: string | null;
  needsReturn: boolean;
  rationale: string;
}

/**
 * Formats a DraftDecision note body with a deterministic split summary line so
 * `ArbitrationExecuteView` can prefill mode, split, return flag, and rationale.
 */
export function formatDraftDecisionContent(params: {
  rationale: string;
  buyerBaseUnits?: string | null;
  sellerBaseUnits?: string | null;
  assetCode: string;
  needsReturn?: boolean;
}): string {
  const cleanRationale = params.rationale.trim();
  if (!params.buyerBaseUnits || !params.sellerBaseUnits) {
    return cleanRationale;
  }
  const returnTag = params.needsReturn ? " · Yêu cầu hoàn trả hàng" : "";
  return `${cleanRationale}\n[Dự kiến phân bổ: Người mua ${formatAssetFromBaseUnits(params.buyerBaseUnits, params.assetCode, { showUnit: true })} / Người bán ${formatAssetFromBaseUnits(params.sellerBaseUnits, params.assetCode, { showUnit: true })}${returnTag}]`;
}

function normalizeViAmountToAscii(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (cleaned.includes(",")) {
    return cleaned.replace(/\./g, "").replace(",", ".");
  }
  // If formatted in vi-VN without decimals (e.g. "1.500"), dots are thousands separators
  // unless there is a single dot with <= 2 or 7 decimal digits from raw input.
  const dotParts = cleaned.split(".");
  if (dotParts.length > 2) {
    return dotParts.join("");
  }
  if (dotParts.length === 2 && dotParts[1].length === 3 && Number(dotParts[0]) >= 1) {
    return dotParts.join("");
  }
  return cleaned;
}

/**
 * Extract the latest DraftDecision from `order.history` for the current revision.
 */
export function extractLatestDraftDecision(
  order: LiveOrder,
  assetCode: string,
  principalMinor: string
): ParsedDraftDecision | null {
  const draftEvent = [...order.history].reverse().find((h) => {
    if (h.kind !== "DraftDecision") return false;
    const body = parseActivityBody(h);
    return (
      typeof body.revision !== "number" || body.revision === order.revision
    );
  });
  if (!draftEvent) return null;

  const body = parseActivityBody(draftEvent);
  const rawContent =
    typeof body.content === "string" ? body.content.trim() : "";
  if (!rawContent) return null;

  const splitRegex =
    /\n?\[Dự kiến phân bổ:\s*Người mua\s+([\d.,]+)\s+[A-Z]+\s*\/\s*Người bán\s+[\d.,]+\s+[A-Z]+([^\]]*)\]\s*$/i;
  const match = splitRegex.exec(rawContent);

  let mode: ParsedDraftDecision["mode"] = null;
  let buyerShare: string | null = null;
  let customBuyerInput: string | null = null;
  let needsReturn = false;
  let rationale = rawContent;

  if (match) {
    rationale = rawContent.slice(0, match.index).trim();
    needsReturn = /Yêu cầu hoàn trả hàng/i.test(match[2] ?? "");
    try {
      const parsedBuyer = parseAssetToBaseUnits(
        normalizeViAmountToAscii(match[1]),
        assetCode
      );
      const total = BigInt(principalMinor || "0");
      const buyer = BigInt(parsedBuyer);
      if (buyer >= 0n && buyer <= total) {
        buyerShare = parsedBuyer;
        customBuyerInput = formatBaseUnitsInput(parsedBuyer);
        mode =
          buyer === 0n
            ? "RELEASE_SELLER"
            : buyer === total
              ? "REFUND_BUYER"
              : "SPLIT";
      }
    } catch {
      // Fall back to rationale-only prefill if draft tag is malformed
    }
  }

  return {
    id: draftEvent.id,
    actor: draftEvent.actor,
    at: draftEvent.at,
    mode,
    buyerShare,
    customBuyerInput,
    needsReturn,
    rationale,
  };
}

export interface ArbPortfolioSummary {
  activeCount: number;
  resolvedCount: number;
  urgentSlaCount: number;
  expiredSlaCount: number;
  pendingAcceptCount: number;
  readyToDecideCount: number;
  lockedUsdcMinor: string;
  lockedXlmMinor: string;
  lockedVndTotal: string;
}

export function resolveOrderVndTotal(order: LiveOrder): bigint {
  const asset = getDealAsset(order);
  const amt = BigInt(getDealPrincipalMinor(order) || "0");
  const vndInfo = getDealVndInfo(order);
  if (vndInfo.vndAmount && /^\d+$/.test(vndInfo.vndAmount)) {
    return BigInt(vndInfo.vndAmount);
  }
  const fxNum =
    order.activeQuote?.fxRateNum ??
    order.indicativeFx?.fxRateNum ??
    order.indicativeFx?.vndPerUsdc;
  if (asset === "USDC" && fxNum) {
    const fxDen =
      order.activeQuote?.fxRateDen ?? order.indicativeFx?.fxRateDen ?? "1";
    const est = computeVndFromBaseUnits(amt, fxNum, fxDen);
    if (/^\d+$/.test(est)) return BigInt(est);
  }
  return 0n;
}

export function compareBySlaDeadline(
  a: Pick<LiveArbCaseRow, "summary">,
  b: Pick<LiveArbCaseRow, "summary">,
  direction: "asc" | "desc" = "asc"
): number {
  const dueA = a.summary.reviewDue ?? a.summary.deadline;
  const dueB = b.summary.reviewDue ?? b.summary.deadline;
  const hasA = Boolean(dueA && dueA > 0);
  const hasB = Boolean(dueB && dueB > 0);
  if (!hasA && !hasB) return 0;
  if (!hasA) return 1;
  if (!hasB) return -1;
  return direction === "desc" ? dueB - dueA : dueA - dueB;
}

export function summarizeArbCases(
  rows: LiveArbCaseRow[],
  nowSec = Math.floor(Date.now() / 1000)
): ArbPortfolioSummary {
  let activeCount = 0;
  let resolvedCount = 0;
  let urgentSlaCount = 0;
  let expiredSlaCount = 0;
  let pendingAcceptCount = 0;
  let readyToDecideCount = 0;
  let usdc = 0n;
  let xlm = 0n;
  let vnd = 0n;

  for (const r of rows) {
    if (isTerminalPhase(r.summary.phase)) {
      resolvedCount += 1;
      continue;
    }
    activeCount += 1;
    if (r.stage === "PENDING_ACCEPT") pendingAcceptCount += 1;
    if (r.stage === "READY_TO_DECIDE") readyToDecideCount += 1;

    const due = r.summary.reviewDue ?? r.summary.deadline;
    const urgency = getSlaUrgency(due, nowSec);
    if (urgency.level === "expired") {
      expiredSlaCount += 1;
      urgentSlaCount += 1;
    } else if (urgency.level === "critical") {
      urgentSlaCount += 1;
    }

    if (!r.order) continue;
    const asset = getDealAsset(r.order);
    const amt = BigInt(getDealPrincipalMinor(r.order) || "0");
    if (asset === "USDC") usdc += amt;
    else xlm += amt;

    vnd += resolveOrderVndTotal(r.order);
  }

  return {
    activeCount,
    resolvedCount,
    urgentSlaCount,
    expiredSlaCount,
    pendingAcceptCount,
    readyToDecideCount,
    lockedUsdcMinor: usdc.toString(),
    lockedXlmMinor: xlm.toString(),
    lockedVndTotal: vnd.toString(),
  };
}

export interface DealEscrowDisplayProps {
  amount: string;
  asset: string;
  vndAmount?: string | null;
  indicativeFxRate?: string;
  indicativeFxDen?: string;
  vndLabelMode: "locked" | "indicative";
}

export function getDealEscrowProps(order: LiveOrder): DealEscrowDisplayProps {
  const vndInfo = getDealVndInfo(order);
  const lockedVnd = vndInfo.mode === "locked" ? vndInfo.vndAmount : null;
  return {
    amount: getDealPrincipalMinor(order),
    asset: getDealAsset(order),
    vndAmount: lockedVnd ?? undefined,
    indicativeFxRate: lockedVnd
      ? undefined
      : (order.activeQuote?.fxRateNum ??
          order.indicativeFx?.fxRateNum ??
          order.indicativeFx?.vndPerUsdc ??
          undefined),
    indicativeFxDen:
      order.activeQuote?.fxRateDen ?? order.indicativeFx?.fxRateDen ?? "1",
    vndLabelMode: vndInfo.mode,
  };
}

export { extractDecisionSummary };
