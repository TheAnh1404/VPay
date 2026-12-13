/**
 * Canonical route constants for all VPay portals and workflows.
 */
export const VPAY_ROUTES = {
  // Public & Marketing
  HOME: "/",
  HOW_IT_WORKS: "/how-it-works",
  PRICING: "/pricing",
  HELP: "/help",
  POLICIES: "/policies",
  TESTNET: "/testnet",
  DESIGN_SYSTEM: "/design-system",
  STATES_SHOWCASE: "/states",

  // Auth & Varial Wallet Onboarding
  LOGIN: "/login",
  REGISTER: "/register",
  VERIFY_EMAIL: "/verify-email",
  RESET_PASSWORD: "/reset-password",
  ONBOARDING: "/onboarding",
  RECOVERY: "/recovery",

  // Buyer Join & Checkout (Stellar Testnet / Soroban)
  JOIN_ROOT: "/join",
  JOIN_INVITE: (token: string) => `/join/${encodeURIComponent(token)}`,
  JOIN_AGREEMENT: (token: string) =>
    `/join/${encodeURIComponent(token)}/agreement`,
  CHECKOUT: (id: string) => `/checkout/${encodeURIComponent(id)}`,
  CHECKOUT_QR: (txId?: string) =>
    txId
      ? `/checkout/${encodeURIComponent(txId)}`
      : "/app/transactions",
  CHECKOUT_SUCCESS: (txId: string) =>
    `/checkout/${encodeURIComponent(txId)}/success`,

  // User App Shell (/app/*)
  APP_DASHBOARD: "/app/dashboard",
  APP_TRANSACTIONS: (role?: string) =>
    role
      ? `/app/transactions?role=${encodeURIComponent(role)}`
      : "/app/transactions",
  APP_TX_NEW: "/app/transactions/new",
  APP_TX_DETAIL: (id: string) => `/app/transactions/${encodeURIComponent(id)}`,
  APP_TX_INVITE: (id: string) =>
    `/app/transactions/${encodeURIComponent(id)}/invite`,
  APP_TX_CANCEL: (id: string) =>
    `/app/transactions/${encodeURIComponent(id)}/cancel`,
  APP_TX_TRACKING: (id: string) =>
    `/app/transactions/${encodeURIComponent(id)}/tracking`,
  APP_INSPECTION: (txId: string) =>
    `/app/transactions/${encodeURIComponent(txId)}/inspection`,
  APP_DISPUTE_NEW: (txId: string) =>
    `/app/transactions/${encodeURIComponent(txId)}/dispute/new`,
  APP_DISPUTES: "/app/disputes",
  APP_DISPUTES_FEED: "/app/jury",
  APP_DISPUTE_DETAIL: (disputeId: string) =>
    `/app/disputes/${encodeURIComponent(disputeId)}`,
  APP_JURY: "/app/jury",
  APP_JURY_CASE: (id: string) => `/app/jury/cases/${encodeURIComponent(id)}`,
  APP_JURY_HISTORY: "/app/jury/history",
  APP_DISPUTE_EVIDENCE: (id: string) =>
    `/app/disputes/${encodeURIComponent(id)}/evidence`,
  APP_DISPUTE_RESPOND: (id: string) =>
    `/app/disputes/${encodeURIComponent(id)}/respond`,
  APP_DISPUTE_DECISION: (id: string) =>
    `/app/disputes/${encodeURIComponent(id)}/decision`,
  APP_DISPUTE_RETURN: (id: string) =>
    `/app/disputes/${encodeURIComponent(id)}/return`,
  APP_DISPUTE_RETURN_SUBMIT: (id: string) =>
    `/app/disputes/${encodeURIComponent(id)}/return/submit`,
  APP_DISPUTE_RETURN_INSPECT: (id: string) =>
    `/app/disputes/${encodeURIComponent(id)}/return/inspect`,
  APP_DISPUTE_SECONDARY: (id: string) =>
    `/app/disputes/${encodeURIComponent(id)}/secondary`,
  APP_FINANCE: "/app/finance",
  APP_FINANCE_DETAIL: (id: string) =>
    `/app/finance/${encodeURIComponent(id)}`,
  APP_FINANCE_RECEIPT: (id: string) =>
    `/app/finance/${encodeURIComponent(id)}/receipt`,
  APP_FINANCE_VERIFY: (id: string) =>
    `/app/finance/${encodeURIComponent(id)}/verify`,
  APP_NOTIFICATIONS: "/app/notifications",
  APP_SETTINGS: "/app/settings",
  APP_SECURITY: "/app/security",
  APP_SUPPORT: "/app/support",

  // Seller Views (/app/seller/*)
  APP_CREATE_ESCROW: "/app/transactions/new",
  APP_SHARE_INVITE: (txId: string) =>
    `/app/transactions/${encodeURIComponent(txId)}/invite`,
  APP_SELLER_ORDERS: "/app/seller/transactions",
  APP_SELLER_REPORT: "/app/seller/report",
  APP_SELLER_SHIPMENT: (txId: string) =>
    `/app/seller/transactions/${encodeURIComponent(txId)}/shipment`,

  // Arbitrator Portal (/arbitration/*)
  ARBITRATION_DASHBOARD: "/arbitration/dashboard",
  ARBITRATION_QUEUE: "/arbitration/queue",
  ARBITRATION_CASES: "/arbitration/cases",
  ARBITRATION_CASE: (caseId: string) =>
    `/arbitration/cases/${encodeURIComponent(caseId)}`,
  ARBITRATION_PREPARE: (id: string) =>
    `/arbitration/cases/${encodeURIComponent(id)}/prepare`,
  ARBITRATION_EXECUTE: (id: string) =>
    `/arbitration/cases/${encodeURIComponent(id)}/execute`,
  ARBITRATION_HISTORY: "/arbitration/history",
  ARBITRATION_NOTIFICATIONS: "/arbitration/notifications",

  // Administration Portal (/admin/*)
  ADMIN_DASHBOARD: "/admin/dashboard",
  ADMIN_USERS: "/admin/users",
  ADMIN_TRANSACTIONS: "/admin/transactions",
  ADMIN_TX_DETAIL: (id: string) =>
    `/admin/transactions/${encodeURIComponent(id)}`,
  ADMIN_RECONCILIATION: "/admin/reconciliation",
  ADMIN_SHIPPING: "/admin/shipping",
  ADMIN_ARBITRATION: "/admin/arbitration",
  ADMIN_STELLAR: "/admin/stellar",
  ADMIN_LOGS: "/admin/logs",
  ADMIN_SUPPORT: "/admin/support",
  ADMIN_REPORTS: "/admin/reports",
  ADMIN_POLICY: "/admin/policy",
  ADMIN_NOTIFICATIONS: "/admin/notifications",
} as const;

const RETURN_ORIGIN = "https://vpay.invalid";

/**
 * Validate a relative internal navigation href against open-redirect vectors.
 * Rejects external origins, `javascript:`/`data:` URIs, protocol-relative `//...`,
 * and `/\...` backslash paths; allows only single-slash relative internal paths.
 */
export function safeInternalHref(
  raw: string | null | undefined,
  fallback: string = VPAY_ROUTES.APP_DASHBOARD
): string {
  const safeFallback =
    typeof fallback === "string" &&
    fallback.startsWith("/") &&
    !/^\/[\\/]/.test(fallback)
      ? fallback
      : VPAY_ROUTES.APP_DASHBOARD;
  const value = typeof raw === "string" ? raw.trim() : "";
  if (
    !value ||
    !value.startsWith("/") ||
    /^\/[\\/]/.test(value) ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return safeFallback;
  }
  try {
    const url = new URL(value, RETURN_ORIGIN);
    if (
      url.origin !== RETURN_ORIGIN ||
      !url.pathname.startsWith("/") ||
      /^\/[\\/]/.test(url.pathname)
    ) {
      return safeFallback;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return safeFallback;
  }
}

export function authDestination(raw: string | null): string {
  const value = raw?.trim();
  if (!value?.startsWith("/") || /^\/[\\/]/.test(value)) {
    return VPAY_ROUTES.APP_DASHBOARD;
  }
  try {
    const url = new URL(value, RETURN_ORIGIN);
    if (
      url.origin === RETURN_ORIGIN &&
      /^\/(app|join|checkout|admin|arbitration|testnet|how-it-works|pricing|help|policies|onboarding|recovery)(?:\/|$)/.test(
        url.pathname
      )
    ) {
      return `${url.pathname}${url.search}${url.hash}`;
    }
  } catch {
    return VPAY_ROUTES.APP_DASHBOARD;
  }
  return VPAY_ROUTES.APP_DASHBOARD;
}

export function authHref(route: string, next: string): string {
  return `${route}?${new URLSearchParams({ next: authDestination(next) })}`;
}

/**
 * @deprecated Retained temporarily only so unmigrated mock feature views compile
 * during Phase 2 migration. Do not reference in new or rewired code.
 */
export const DEFAULT_DEMO_IDS = {
  INVITE_TOKEN: "",
  TX_LOCKED: "",
  TX_INSPECTION: "",
  TX_SHIPPING: "",
  TX_DISPUTED: "",
  TX_AWAITING_QR: "",
  TX_COMPLETED: "",
  DISPUTE_PRIMARY: "",
  ARB_CASE_PRIMARY: "",
  FINANCE_PRIMARY: "",
  RETURN_PRIMARY: "",
} as const;
