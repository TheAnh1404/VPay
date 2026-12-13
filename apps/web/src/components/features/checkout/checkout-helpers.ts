import type { LiveOrder } from "@/types/vpay";

/**
 * Standard Soroban escrow network-fee fallback estimate (1,000,000 stroops = 0.1 XLM),
 * aligned with backend preflight (`DEFAULT_ESTIMATED_FEE_STROOPS`) and public fee copy.
 */
export const ESTIMATED_NETWORK_FEE_STROOPS = "1000000";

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

function consentStorageKey(token: string): string {
  return `vpay:invite-consent:${token}`;
}

/**
 * Reads persisted agreement consent for an invite token, matching exact version & hash.
 * Ensures buyers moving between `/join/[token]` and `/join/[token]/agreement` never have to re-tick.
 */
export function readInviteConsent(
  token: string,
  version: number,
  hash: string
): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.sessionStorage.getItem(consentStorageKey(token));
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { version?: number; hash?: string } | null;
    return parsed?.version === version && parsed?.hash === hash;
  } catch {
    return false;
  }
}

/**
 * Persists or clears agreement consent for an invite token across join & agreement views.
 */
export function writeInviteConsent(
  token: string,
  version: number,
  hash: string,
  agreed: boolean
): void {
  if (typeof window === "undefined") return;
  try {
    const key = consentStorageKey(token);
    if (agreed) {
      window.sessionStorage.setItem(key, JSON.stringify({ version, hash }));
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage failures in restricted browsing contexts
  }
}
