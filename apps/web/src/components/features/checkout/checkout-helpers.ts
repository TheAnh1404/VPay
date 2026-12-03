import type { LiveOrder } from "@/types/vpay";

export function fundingState(
  deal: Pick<LiveOrder, "phase" | "revision" | "reserved_until" | "receipts">,
  now = Math.floor(Date.now() / 1000)
) {
  const intent = deal.receipts.findLast((receipt) => receipt.action === "fund");
  if (
    deal.revision > 0 &&
    !["AwaitingBuyer", "Reserved", "Processing", "Cancelled"].includes(deal.phase)
  ) return "confirmed";
  if (intent?.status === "Submitted" || intent?.status === "RecoveryRequired") return "pending";
  if (deal.phase === "Cancelled") return "cancelled";
  if (deal.phase === "Processing" && intent?.status !== "Failed" && intent?.status !== "Expired") {
    return intent?.status === "Prepared" ? "prepared" : "pending";
  }
  if (intent?.status === "Failed") return "failed";
  if (intent?.status === "Expired" || (deal.phase === "Reserved" && deal.reserved_until <= now)) {
    return "expired";
  }
  return "unfunded";
}

export interface XlmCheckoutSummary {
  amountStroops: string;
  platformFeeStroops: string;
  totalLockStroops: string;
  inspectionSeconds: number;
  shipWindowSeconds: number;
  returnWindowSeconds: number;
}

export function getXlmCheckoutSummary(deal: Pick<LiveOrder, "terms">): XlmCheckoutSummary {
  return {
    amountStroops: deal.terms.amount,
    platformFeeStroops: "0",
    totalLockStroops: deal.terms.amount,
    inspectionSeconds: deal.terms.inspection,
    shipWindowSeconds: deal.terms.ship_window,
    returnWindowSeconds: deal.terms.return_window,
  };
}
