"use client";

import { useCallback, useEffect, useState } from "react";
import {
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import { isFreshAuthError as _isFreshAuthError } from "@/lib/errors";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS, phaseLabel as canonicalPhaseLabel } from "@/lib/terminology";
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

export const isFreshAuthError = _isFreshAuthError;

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
        reason: `Ở giai đoạn ${canonicalPhaseLabel("ReturnInspect")}, chỉ Người bán có quyền mở ${TERMS.RETURN_DISPUTED.toLowerCase()}.`,
      };
    }
    if (order.deadline > 0 && nowSec >= order.deadline) {
      return {
        eligible: false,
        reason: `Đã hết thời hạn kiểm tra hàng hoàn để mở ${TERMS.RETURN_DISPUTED.toLowerCase()}.`,
      };
    }
    return { eligible: true };
  }

  if (phase === "ReturnRequired") {
    if (order.deadline > 0 && nowSec < order.deadline) {
      return {
        eligible: false,
        reason: `Chỉ có thể mở ${TERMS.RETURN_DISPUTED.toLowerCase()} khi đã đến hoặc quá hạn trả hàng.`,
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
  return getEvidenceUploadEligibility(order, userAddress).allowed;
}

export function getEvidenceUploadEligibility(
  order: LiveOrder,
  userAddress: string
): { allowed: boolean; reason?: string } {
  if (isTerminalPhase(order.phase)) {
    return {
      allowed: false,
      reason: `${TERMS.DEAL} đã kết thúc (${canonicalPhaseLabel(order.phase)}) nên không thể bổ sung chứng cứ mới.`,
    };
  }
  const isBuyer = order.buyer === userAddress;
  const isSeller = order.seller === userAddress;
  if (!isBuyer && !isSeller) {
    return {
      allowed: false,
      reason: "Chỉ Người mua hoặc Người bán của giao dịch này mới có quyền tải lên bằng chứng.",
    };
  }
  if (isBuyer && order.revision <= 0) {
    return {
      allowed: false,
      reason: "Người mua chỉ có thể tải bằng chứng sau khi giao dịch đã được ký quỹ.",
    };
  }
  return { allowed: true };
}

export function formatBytesVi(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MiB`;
}

export function getDealFxParams(order: LiveOrder): {
  fxRateNum: string | null;
  fxRateDen: string | null;
  vndTotal: string | null;
} {
  const vndInfo = getDealVndInfo(order);
  const fxRateNum =
    order.activeQuote?.fxRateNum ??
    order.indicativeFx?.fxRateNum ??
    order.indicativeFx?.vndPerUsdc ??
    null;
  const fxRateDen =
    order.activeQuote?.fxRateDen ??
    order.indicativeFx?.fxRateDen ??
    "1";
  return {
    fxRateNum,
    fxRateDen,
    vndTotal: vndInfo.mode === "locked" ? vndInfo.vndAmount : null,
  };
}

export interface NextStepGuidance {
  phaseText: string;
  actionTitle: string;
  actionDescription: string;
  deciderLabel: string;
  deadlineUnix: number;
  tone: "info" | "warning" | "emerald" | "destructive";
  ctaLabel?: string;
  ctaHref?: string;
}

export function getNextStepGuidance(
  order: LiveOrder,
  userAddress?: string | null
): NextStepGuidance {
  const isBuyer = Boolean(userAddress && order.buyer === userAddress);
  const isSeller = Boolean(userAddress && order.seller === userAddress);
  const returnShipment = order.shipments.find((s) => s.leg === "return");
  const phaseText = canonicalPhaseLabel(order.phase);
  const jury = order.juryCase;

  if (order.phase === "Disputed") {
    if (jury && jury.status === "Resolved" && jury.settlementStatus !== "APPLIED") {
      return {
        phaseText,
        actionTitle: `${TERMS.JURY} đã bỏ phiếu — chờ ${TERMS.ARBITRATOR} ký cuối`,
        actionDescription:
          "Hội đồng Cộng đồng (9 thành viên) đã chốt kết quả bỏ phiếu. Theo quy trình an toàn, Trọng tài viên VPay sẽ kiểm tra và ký xác nhận lệnh phân bổ cuối cùng trên Stellar.",
        deciderLabel: `${TERMS.JURY} (đã bỏ phiếu) → ${TERMS.ARBITRATOR} ký on-chain`,
        deadlineUnix: order.deadline,
        tone: "warning",
        ctaLabel: "Xem hồ sơ & thỏa thuận",
        ctaHref: VPAY_ROUTES.APP_DISPUTE_DETAIL(order.id),
      };
    }

    if (jury && jury.status !== "Resolved") {
      return {
        phaseText,
        actionTitle: `${TERMS.JURY} đang xét xử kín`,
        actionDescription:
          "Hồ sơ đang được 9 thành viên Hội đồng Cộng đồng xem xét bỏ phiếu kín. Sau khi Hội đồng bỏ phiếu xong, Trọng tài viên vẫn ký xác nhận quyết định cuối cùng trên Stellar.",
        deciderLabel: `${TERMS.JURY} → ${TERMS.ARBITRATOR} ký cuối`,
        deadlineUnix: order.deadline,
        tone: "info",
        ctaLabel: "Theo dõi phiên Hội đồng",
        ctaHref: VPAY_ROUTES.APP_JURY_CASE(jury.caseId),
      };
    }

    if (!order.assigned) {
      return {
        phaseText,
        actionTitle: `Chờ phân công ${TERMS.ARBITRATOR}`,
        actionDescription:
          "Hồ sơ khiếu nại đã khóa giải ngân. Trong lúc chờ phân công Trọng tài viên, hai bên có thể bổ sung bằng chứng, gửi giải trình hoặc đề xuất thỏa thuận.",
        deciderLabel: `${TERMS.ARBITRATOR} VPay (hoặc ${TERMS.JURY} nếu chuyển xét xử)`,
        deadlineUnix: order.deadline,
        tone: "warning",
        ctaLabel: "Bổ sung bằng chứng",
        ctaHref: VPAY_ROUTES.APP_DISPUTE_EVIDENCE(order.id),
      };
    }

    return {
      phaseText,
      actionTitle: `${TERMS.ARBITRATOR} đang xem xét hồ sơ ${TERMS.DISPUTE.toLowerCase()}`,
      actionDescription:
        "Hãy bổ sung đầy đủ ảnh/video bằng chứng hoặc gửi giải trình phản hồi. Hai bên cũng có thể đề xuất thỏa thuận trực tiếp trước khi Trọng tài viên ra phán quyết.",
      deciderLabel: `${TERMS.ARBITRATOR} VPay`,
      deadlineUnix: order.deadline,
      tone: "warning",
      ctaLabel: isBuyer || isSeller ? "Gửi giải trình" : "Xem hồ sơ",
      ctaHref:
        isBuyer || isSeller
          ? VPAY_ROUTES.APP_DISPUTE_RESPOND(order.id)
          : VPAY_ROUTES.APP_DISPUTE_DETAIL(order.id),
    };
  }

  if (order.phase === "ReturnRequired") {
    if (isBuyer) {
      return returnShipment
        ? {
            phaseText,
            actionTitle: "Đang vận chuyển hàng hoàn về Người bán",
            actionDescription:
              "Bạn đã khai báo vận đơn hoàn. Hãy theo dõi hành trình giao nhận; khi hàng tới nơi, Người bán sẽ kiểm tra để hoàn tất hoàn tiền.",
            deciderLabel: "Đơn vị vận chuyển → Người bán kiểm tra",
            deadlineUnix: order.deadline,
            tone: "info",
            ctaLabel: "Theo dõi lộ trình hoàn hàng",
            ctaHref: VPAY_ROUTES.APP_DISPUTE_RETURN(order.id),
          }
        : {
            phaseText,
            actionTitle: "Bạn cần gửi hàng hoàn & khai báo vận đơn",
            actionDescription:
              "Theo phán quyết, tiền hoàn chỉ được giải ngân sau khi bạn gửi trả hàng đúng địa chỉ và khai báo mã vận đơn trước thời hạn.",
            deciderLabel: "Người mua gửi hàng → Người bán kiểm tra",
            deadlineUnix: order.deadline,
            tone: "destructive",
            ctaLabel: "Gửi vận đơn hoàn ngay",
            ctaHref: VPAY_ROUTES.APP_DISPUTE_RETURN_SUBMIT(order.id),
          };
    }
    if (isSeller) {
      return {
        phaseText,
        actionTitle: returnShipment
          ? "Chờ nhận kiện hàng hoàn từ Người mua"
          : "Cập nhật địa chỉ & chờ Người mua gửi hàng hoàn",
        actionDescription: returnShipment
          ? "Người mua đã khai báo vận đơn hoàn. Khi nhận được kiện hàng, bạn sẽ kiểm tra và xác nhận hoàn tất."
          : "Hãy kiểm tra/cập nhật địa chỉ nhận hàng hoàn để Người mua gửi trả đúng nơi. Nếu quá hạn mà chưa có vận đơn, bạn có thể mở Khiếu nại hàng hoàn.",
        deciderLabel: "Người mua gửi hàng hoàn",
        deadlineUnix: order.deadline,
        tone: "warning",
        ctaLabel: "Xem lộ trình & địa chỉ hoàn",
        ctaHref: VPAY_ROUTES.APP_DISPUTE_RETURN(order.id),
      };
    }
    return {
      phaseText,
      actionTitle: "Đang chờ Người mua hoàn trả hàng",
      actionDescription: "Người mua cần gửi hàng hoàn trước thời hạn quy định.",
      deciderLabel: "Người mua gửi hàng",
      deadlineUnix: order.deadline,
      tone: "info",
      ctaLabel: "Xem lộ trình hoàn hàng",
      ctaHref: VPAY_ROUTES.APP_DISPUTE_RETURN(order.id),
    };
  }

  if (order.phase === "ReturnInspect") {
    if (isSeller) {
      return {
        phaseText,
        actionTitle: "Bạn cần kiểm tra hàng hoàn trước hạn",
        actionDescription:
          "Kiện hàng hoàn đã tới nơi. Hãy kiểm tra tình trạng thực tế và xác nhận Giải ngân/Hoàn tiền theo phán quyết, hoặc mở Khiếu nại hàng hoàn nếu phát hiện hư hỏng/sai lệch.",
        deciderLabel: "Người bán kiểm tra (hoặc Trọng tài viên nếu có khiếu nại hàng hoàn)",
        deadlineUnix: order.deadline,
        tone: "destructive",
        ctaLabel: "Kiểm tra hàng hoàn",
        ctaHref: VPAY_ROUTES.APP_DISPUTE_RETURN_INSPECT(order.id),
      };
    }
    return {
      phaseText,
      actionTitle: "Người bán đang kiểm tra hàng hoàn",
      actionDescription:
        "Người bán đang đối chiếu kiện hàng hoàn trước hạn. Nếu không phát sinh Khiếu nại hàng hoàn, hệ thống sẽ hoàn tất phân bổ theo phán quyết.",
      deciderLabel: "Người bán kiểm tra",
      deadlineUnix: order.deadline,
      tone: "info",
      ctaLabel: "Xem lộ trình hoàn hàng",
      ctaHref: VPAY_ROUTES.APP_DISPUTE_RETURN(order.id),
    };
  }

  if (order.phase === "ReturnDisputed") {
    return {
      phaseText,
      actionTitle: `${TERMS.RETURN_DISPUTED} — Chờ ${TERMS.ARBITRATOR} tái phân xử`,
      actionDescription:
        "Đã phát sinh khiếu nại đối với kiện hàng hoàn hoặc quá hạn hoàn trả. Hai bên có thể bổ sung chứng cứ và giải trình để Trọng tài viên đưa ra phán quyết cuối cùng.",
      deciderLabel: `${TERMS.ARBITRATOR} VPay`,
      deadlineUnix: order.deadline,
      tone: "destructive",
      ctaLabel: "Mở trang Khiếu nại hàng hoàn",
      ctaHref: VPAY_ROUTES.APP_DISPUTE_SECONDARY(order.id),
    };
  }

  if (isTerminalPhase(order.phase)) {
    return {
      phaseText,
      actionTitle: `Giao dịch đã kết thúc (${phaseText})`,
      actionDescription:
        "Hợp đồng ký quỹ đã hoàn tất phân bổ trên sổ cái Stellar. Bạn có thể xem lại phán quyết, bằng chứng và biên nhận giao dịch.",
      deciderLabel: "Đã hoàn tất trên Stellar",
      deadlineUnix: 0,
      tone: "emerald",
      ctaLabel: "Xem chi tiết giao dịch gốc",
      ctaHref: VPAY_ROUTES.APP_TX_DETAIL(order.id),
    };
  }

  return {
    phaseText,
    actionTitle: `Trạng thái hiện tại: ${phaseText}`,
    actionDescription: "Theo dõi thông tin hồ sơ và các mốc thời hạn bên dưới.",
    deciderLabel: `${TERMS.ARBITRATOR} / Hệ thống VPay`,
    deadlineUnix: order.deadline,
    tone: "info",
    ctaLabel: "Xem giao dịch gốc",
    ctaHref: VPAY_ROUTES.APP_TX_DETAIL(order.id),
  };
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
    returnFeePayer: needsReturn &&
      (confirmedBody.returnFeePayer === "buyer" || confirmedBody.returnFeePayer === "seller")
      ? confirmedBody.returnFeePayer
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
