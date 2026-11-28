import type { LiveOrder } from "@/types/vpay";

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
