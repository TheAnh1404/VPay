import {
  formatDurationVi,
  truncateMiddle,
} from "@/lib/formatters";
import { ApiFailure, api, stellarService } from "@/services/stellar.service";
import { walletForDeal } from "@/lib/wallet";
import type {
  AdminDashboardOverview,
  AdminPolicyUpdateInput,
  AdminUserPermissionInput,
  ArbitrationCase,
  ArbitrationVerdict,
  CreateEscrowInput,
  CreateJuryCaseInput,
  CreateLiveDealInput,
  DashboardStats,
  DealListFilter,
  DeclareShipmentResult,
  DisputeCase,
  DisputeReason,
  DisputeStatus,
  EscrowPhase,
  EscrowStatus,
  EscrowTransaction,
  HealthInfo,
  JurorProfileDTO,
  JuryCaseStatusDTO,
  JuryClaimPrepareResult,
  JuryClaimSubmitResult,
  JuryCourtroomDTO,
  JuryEngagementKind,
  JuryFeedPostDTO,
  JuryFeedTab,
  JuryHistoryItemDTO,
  JuryInvitationDTO,
  JurySide,
  JuryVotePreflightDTO,
  JuryVotePrepareResult,
  JuryVoteSubmitResult,
  LiveActivity,
  LiveAdminUser,
  LiveAlert,
  LiveDealSummary,
  LiveInvitePreview,
  LiveInviteTerms,
  LiveOpsDeal,
  LiveOrder,
  LivePolicy,
  LivePortfolio,
  LiveReceipt,
  LiveUser,
  LiveWalletOverview,
  MailDeliveryOverview,
  NotificationInboxResponse,
  NotificationPreferences,
  NotificationUnreadSummary,
  PostNoteInput,
  PreflightResult,
  PrepareActionCommand,
  PreparedIntent,
  QuoteDTO,
  SubmitTxResult,
  TrustlinePrepareResult,
  TrustlineSubmitResult,
  UpdateLiveTermsInput,
  VPayParticipant,
} from "@/types/vpay";

function enc(value: string): string {
  return encodeURIComponent(value);
}

function parseVndNumberSafe(vndRaw: string | null | undefined): number {
  if (!vndRaw || !/^\d+$/.test(vndRaw)) return 0;
  const n = Number(vndRaw);
  return Number.isSafeInteger(n) ? n : 0;
}

function resolveDealAsset(src: {
  escrowAsset?: string;
  terms?: { asset?: string; escrowAsset?: string };
}): "USDC" | "XLM" {
  const raw = (
    src.escrowAsset ||
    src.terms?.escrowAsset ||
    src.terms?.asset ||
    "XLM"
  ).toUpperCase();
  return raw === "USDC" ? "USDC" : "XLM";
}

function resolveDealVndValue(
  src: Pick<
    LiveDealSummary,
    "quotedVnd" | "activeQuote" | "indicativeFx" | "terms"
  >
): number {
  return parseVndNumberSafe(
    src.quotedVnd ??
      src.activeQuote?.priceVnd ??
      src.terms.amountVnd ??
      src.indicativeFx?.indicativeVnd
  );
}

function mapPhaseToLegacyStatus(phase: string): EscrowStatus {
  switch (phase as EscrowPhase) {
    case "AwaitingBuyer":
      return "PENDING_BUYER_JOIN";
    case "Reserved":
    case "Processing":
      return "AWAITING_PAYMENT";
    case "Funded":
    case "CancelPending":
      return "ESCROW_LOCKED";
    case "Shipped":
      return "SHIPPING";
    case "Inspecting":
      return "INSPECTION_72H";
    case "Disputed":
    case "ReturnRequired":
    case "ReturnInspect":
      return "DISPUTED";
    case "ReturnDisputed":
      return "ARBITRATION_REVIEW";
    case "Released":
    case "Split":
      return "COMPLETED";
    case "Refunded":
      return "REFUNDED";
    case "Cancelled":
      return "CANCELLED";
    default:
      return "PENDING_BUYER_JOIN";
  }
}

function mapLegacyStatusToPhase(status?: EscrowStatus): string | undefined {
  if (!status) return undefined;
  switch (status) {
    case "DRAFT":
    case "PENDING_BUYER_JOIN":
      return "AwaitingBuyer";
    case "AWAITING_PAYMENT":
      return "Reserved";
    case "ESCROW_LOCKED":
      return "Funded";
    case "SHIPPING":
      return "Shipped";
    case "INSPECTION_72H":
      return "Inspecting";
    case "DISPUTED":
      return "Disputed";
    case "ARBITRATION_REVIEW":
      return "ReturnDisputed";
    case "COMPLETED":
      return "Released";
    case "REFUNDED":
      return "Refunded";
    case "CANCELLED":
      return "Cancelled";
    default:
      return undefined;
  }
}

function participantFromAddress(
  address: string,
  roleLabel: string
): VPayParticipant {
  const shortAddr = truncateMiddle(address, 5, 4);
  return {
    id: address,
    name: `${roleLabel} (${shortAddr})`,
    phoneMasked: shortAddr,
    avatarInitials: address.slice(0, 2).toUpperCase(),
    rating: 5,
    completedDeals: 0,
    stellarAddress: address,
  };
}

function mapOrderOrSummaryToLegacyTx(
  src: LiveDealSummary | LiveOrder
): EscrowTransaction {
  const order = "financial" in src ? src : undefined;
  const asset = resolveDealAsset(src);
  const amountVnd = resolveDealVndValue(src);
  const contractId = src.contract || stellarService.getContractAddress();
  const outbound = order?.shipments.find((s) => s.leg === "outbound");

  return {
    id: src.id,
    code: src.id,
    inviteToken: src.hash,
    title: src.terms.title,
    category: `Ký quỹ Stellar (${asset})`,
    description: src.terms.description || src.terms.commitments || "",
    conditionNotes: src.terms.condition || src.terms.returnTerms || "",
    amountVnd,
    escrowFeeVnd: 0,
    feePayer: "BUYER",
    paymentMethod: asset === "USDC" ? "STELLAR_USDC" : "STELLAR_XLM",
    status: mapPhaseToLegacyStatus(src.phase),
    inspectionHours: Math.max(1, Math.round(src.terms.inspection / 3600)),
    seller: participantFromAddress(src.seller, "Người bán"),
    buyer: src.buyer
      ? participantFromAddress(src.buyer, "Người mua")
      : undefined,
    shipment: outbound
      ? {
          carrier: "VPay Simulated Carrier",
          trackingCode: outbound.tracking,
          shippedAt: outbound.last_at
            ? new Date(outbound.last_at * 1000).toISOString()
            : undefined,
          originCity: "Stellar Testnet",
          destinationCity: "Người nhận",
          trackingCheckpoints: [
            {
              title: `${outbound.tracking} (${outbound.status})`,
              location: "VPay Logistics",
              timestamp: outbound.last_at
                ? new Date(outbound.last_at * 1000).toISOString()
                : new Date(src.created * 1000).toISOString(),
              completed: outbound.status === "Delivered",
            },
          ],
        }
      : undefined,
    inspection:
      src.phase === "Inspecting"
        ? {
            startedAt: new Date(src.created * 1000).toISOString(),
            expiresAt: new Date(src.deadline * 1000).toISOString(),
            durationHours: Math.max(1, Math.round(src.terms.inspection / 3600)),
            checklist: [
              {
                id: "chk-terms",
                label: src.terms.commitments || "Đúng cam kết điều khoản",
                checked: false,
              },
            ],
          }
        : undefined,
    stellarContractId: contractId,
    stellarRefs: (order?.receipts ?? []).map((r) => ({
      hash: r.hash,
      contractId,
      network: "TESTNET",
      method:
        r.action === "fund"
          ? "fund_escrow"
          : r.action === "dispute"
            ? "open_dispute"
            : r.action === "decide"
              ? "resolve_dispute"
              : "confirm_delivery",
      timestamp: new Date(r.created * 1000).toISOString(),
      explorerUrl: stellarService.getExplorerTxUrl(r.hash),
    })),
    timeline: (order?.history ?? []).map((h) => ({
      id: String(h.id),
      title: h.kind,
      description: h.body,
      timestamp: new Date(h.at * 1000).toISOString(),
      actor:
        h.actor === src.buyer
          ? "BUYER"
          : h.actor === src.seller
            ? "SELLER"
            : h.actor === src.assigned
              ? "ARBITRATOR"
              : "SYSTEM",
      status: "completed",
    })),
    disputeId: ["Disputed", "ReturnRequired", "ReturnInspect", "ReturnDisputed"].includes(
      src.phase
    )
      ? src.id
      : undefined,
    createdAt: new Date(src.created * 1000).toISOString(),
    updatedAt: new Date((src.checked || src.created) * 1000).toISOString(),
  };
}

function mapOrderToLegacyDispute(order: LiveOrder): DisputeCase {
  const status: DisputeStatus =
    order.phase === "Refunded"
      ? "RESOLVED_BUYER_REFUND"
      : order.phase === "Released"
        ? "RESOLVED_SELLER_RELEASE"
        : order.phase === "Split"
          ? "RESOLVED_SPLIT"
          : order.assigned
            ? "UNDER_ARBITRATION"
            : "OPEN";

  const amountVnd = resolveDealVndValue(order);

  return {
    id: order.id,
    code: order.id,
    transactionId: order.id,
    transactionCode: order.id,
    transactionTitle: order.terms.title,
    amountVnd,
    reason: "OTHER",
    reasonLabel: `Tranh chấp (${order.phase})`,
    status,
    openedBy: "BUYER",
    summary: order.terms.description || order.terms.commitments,
    requestedAction: order.terms.returnTerms || formatDurationVi(order.terms.return_window),
    requestedRefundVnd: amountVnd,
    evidence: order.evidence.map((e) => ({
      id: e.id,
      submittedBy: e.actor === order.seller ? "SELLER" : "BUYER",
      submitterName: truncateMiddle(e.actor, 5, 4),
      type: "IMAGE",
      title: e.name,
      description: `SHA-256: ${e.hash}`,
      fileUrl: stellarService.getEvidenceDownloadUrl(order.id, e.id),
      fileSizeLabel: "Đã lưu",
      sha256Hash: e.hash,
      uploadedAt: new Date(e.at * 1000).toISOString(),
      verifiedOnChain: true,
    })),
    messages: order.history
      .filter((h) => h.kind === "Response" || h.kind === "EvidenceRequest")
      .map((h) => ({
        id: String(h.id),
        senderRole:
          h.actor === order.buyer
            ? "BUYER"
            : h.actor === order.seller
              ? "SELLER"
              : "ARBITRATOR",
        senderName: truncateMiddle(h.actor, 5, 4),
        content: h.body,
        timestamp: new Date(h.at * 1000).toISOString(),
      })),
    responseDeadlineAt: new Date(order.deadline * 1000).toISOString(),
    createdAt: new Date(order.created * 1000).toISOString(),
    updatedAt: new Date((order.checked || order.created) * 1000).toISOString(),
  };
}

function mapOrderToLegacyArbitration(order: LiveOrder): ArbitrationCase {
  const tx = mapOrderOrSummaryToLegacyTx(order);
  const dispute = mapOrderToLegacyDispute(order);
  const remainingSec = Math.max(0, order.deadline - Math.floor(Date.now() / 1000));

  return {
    id: order.id,
    caseNumber: order.id,
    disputeId: order.id,
    transactionId: order.id,
    transactionCode: order.id,
    title: order.terms.title,
    category: `Stellar Soroban Escrow (${resolveDealAsset(order)})`,
    amountVnd: resolveDealVndValue(order),
    priority: remainingSec < 14400 ? "HIGH" : "MEDIUM",
    slaRemainingHours: Math.ceil(remainingSec / 3600),
    assignedArbitrator: {
      id: order.assigned ?? "",
      name: order.assigned ? truncateMiddle(order.assigned, 6, 4) : "Chưa phân công",
      badgeCode: "RESOLVER",
      stellarAddress: order.assigned ?? "",
    },
    dispute,
    transaction: tx,
  };
}

/**
 * Live VPay Escrow Client over `/api/v1/*` and Varial Soroban signing.
 */
export const escrowService = {
  /* -------------------------------------------------------------------------
   * Public & Policy Endpoints
   * ----------------------------------------------------------------------- */
  health: () => api<HealthInfo>("health"),

  getPolicy: () => api<LivePolicy>("policy"),

  recordInviteOpen: (token: string) => api(`invites/${enc(token)}/opened`, {}),

  getInvitePreview: (token: string) =>
    api<LiveInvitePreview>(`invites/${enc(token)}`),

  getInviteTerms: (token: string) =>
    api<LiveInviteTerms>(`invites/${enc(token)}/terms`),

  acceptInvite: (token: string, body: { version: number; hash: string; walletAddress?: string }) =>
    api<LiveDealSummary>(`invites/${enc(token)}/accept`, body),

  /* -------------------------------------------------------------------------
   * Identity, Portfolio, Wallet & Notifications
   * ----------------------------------------------------------------------- */
  getMe: () => api<LiveUser>("me"),

  updateMe: (name: string) => api<LiveUser>("me", { name }),

  logout: () => api<{ ok: boolean }>("auth/logout", {}),

  logoutAll: () => api<{ ok: boolean }>("auth/logout-all", {}),

  getDashboard: () => api<LivePortfolio>("dashboard"),

  getWallet: (address?: string) => api<LiveWalletOverview>(address ? `wallet?address=${enc(address)}` : "wallet"),

  getWalletHistory: () => api<LiveReceipt[]>("wallet/history"),

  prepareTrustline: (body?: {
    walletAddress?: string;
    assetCode?: "USDC";
    assetIssuer?: string;
  }) =>
    api<TrustlinePrepareResult>(
      "wallet/trustline/prepare",
      body ?? { assetCode: "USDC" }
    ),

  submitTrustline: (body: {
    walletAddress?: string;
    hash: string;
    signedXdr: string;
  }) => api<TrustlineSubmitResult>("wallet/trustline/submit", body),

  enableUsdcTrustline: (address: string, assetIssuer?: string) =>
    stellarService.enableUsdcTrustline(address, assetIssuer),

  getNotifications: () => api<LiveActivity[]>("notifications"),

  getNotificationInbox: (params?: {
    category?: string;
    unreadOnly?: boolean;
    priority?: string;
    q?: string;
    limit?: number;
    offset?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.category && params.category !== "ALL") q.set("category", params.category);
    if (params?.unreadOnly) q.set("unread", "1");
    if (params?.priority && params.priority !== "ALL") q.set("priority", params.priority);
    if (params?.q) q.set("q", params.q);
    if (params?.limit !== undefined) q.set("limit", String(params.limit));
    if (params?.offset !== undefined) q.set("offset", String(params.offset));
    const qs = q.toString();
    return api<NotificationInboxResponse>(qs ? `notifications/inbox?${qs}` : "notifications/inbox");
  },

  getUnreadNotificationCount: () =>
    api<NotificationUnreadSummary>("notifications/unread-count"),

  markNotificationRead: (id: string) =>
    api<NotificationUnreadSummary>(`notifications/${enc(id)}/read`, {}),

  markAllNotificationsRead: (category?: string) =>
    api<NotificationUnreadSummary>("notifications/read-all", category && category !== "ALL" ? { category } : {}),

  archiveNotification: (id: string) =>
    api<NotificationUnreadSummary>(`notifications/${enc(id)}/archive`, {}),

  getNotificationPreferences: () =>
    api<NotificationPreferences>("notification-preferences"),

  updateNotificationPreferences: (body: {
    updates?: boolean;
    deadlines?: boolean;
    channels?: NotificationPreferences["channels"];
    categories?: NotificationPreferences["categories"];
  }) => api<NotificationPreferences>("notification-preferences", body),

  sendTestNotificationEmail: () =>
    api<{ ok: boolean; to: string }>("notifications/test-email", {}),

  adminSendNotification: (body: {
    scope: "target" | "all";
    target?: string;
    category: string;
    priority: string;
    title: string;
    message: string;
    href?: string;
    sendEmail?: boolean;
  }) => api<{ ok: boolean; sentCount: number; queuedEmails: number }>("admin/notifications/send", body),

  adminGetMailDeliveries: () =>
    api<MailDeliveryOverview>("admin/notifications/deliveries"),

  /* -------------------------------------------------------------------------
   * Deal Lifecycle & Soroban Signing
   * ----------------------------------------------------------------------- */
  listDeals: (filter?: DealListFilter) => {
    const q = new URLSearchParams();
    if (filter?.role) q.set("role", filter.role);
    if (filter?.phase) q.set("phase", filter.phase);
    if (filter?.id) q.set("id", filter.id);
    if (filter?.from !== undefined) q.set("from", String(filter.from));
    if (filter?.to !== undefined) q.set("to", String(filter.to));
    if (filter?.cases) q.set("cases", "1");
    if (filter?.limit !== undefined) q.set("limit", String(filter.limit));
    if (filter?.offset !== undefined) q.set("offset", String(filter.offset));
    const qs = q.toString();
    return api<LiveDealSummary[]>(qs ? `transactions?${qs}` : "transactions");
  },

  createDeal: (input: CreateLiveDealInput) =>
    api<{
      id: string;
      invitation: string;
      version: number;
      pricingMode?: string;
      escrowAsset?: string;
    }>("transactions", input),

  getDeal: (id: string) => api<LiveOrder>(`transactions/${enc(id)}`),

  createQuote: (id: string, body?: { version?: number; hash?: string; walletAddress?: string }) =>
    api<QuoteDTO>(`transactions/${enc(id)}/quotes`, body ?? {}),

  getPreflight: (id: string, walletAddress?: string) =>
    api<PreflightResult>(
      walletAddress
        ? `transactions/${enc(id)}/preflight?walletAddress=${enc(walletAddress)}`
        : `transactions/${enc(id)}/preflight`
    ),

  updateDealTerms: (id: string, input: UpdateLiveTermsInput) =>
    api<{ id: string; phase: EscrowPhase }>(
      `transactions/${enc(id)}/terms`,
      input
    ),

  getSellerInvite: (id: string, walletAddress?: string) =>
    api<{ invitation: string | null; expiresAt: number; requiresOriginalLink?: boolean }>(
      walletAddress
        ? `transactions/${enc(id)}/invite?walletAddress=${enc(walletAddress)}`
        : `transactions/${enc(id)}/invite`
    ),

  restoreSellerInvite: (id: string, invitation: string, walletAddress?: string) =>
    api<{ invitation: string }>(`transactions/${enc(id)}/invite/restore`, {
      invitation,
      ...(walletAddress ? { walletAddress } : {}),
    }),

  rotateInvite: (id: string, targetEmail?: string, walletAddress?: string) =>
    api<{ invitation: string }>(`transactions/${enc(id)}/invite`, {
      targetEmail,
      ...(walletAddress ? { walletAddress } : {}),
    }),

  leaveDeal: (id: string, walletAddress?: string) =>
    api<{ id: string; phase: EscrowPhase }>(
      `transactions/${enc(id)}/leave`,
      walletAddress ? { walletAddress } : {}
    ),

  cancelDeal: (id: string, walletAddress?: string) =>
    api<{ id: string; phase: EscrowPhase }>(
      `transactions/${enc(id)}/cancel`,
      walletAddress ? { walletAddress } : {}
    ),

  prepareAction: (id: string, command: PrepareActionCommand) =>
    api<PreparedIntent>(`transactions/${enc(id)}/prepare`, command),

  submitSignedTx: (id: string, body: { hash: string; signedXdr: string }) =>
    api<SubmitTxResult>(`transactions/${enc(id)}/submit`, body),

  invokeAction: (id: string, address: string, command: PrepareActionCommand) =>
    stellarService.invoke(id, address, command),

  reconcileDeal: (id: string, walletAddress?: string) =>
    api<LiveOrder>(
      `transactions/${enc(id)}/reconcile`,
      walletAddress ? { walletAddress } : {}
    ),

  declareShipment: (
    id: string,
    body: { leg: "outbound" | "return"; tracking: string }
  ) =>
    api<DeclareShipmentResult>(`transactions/${enc(id)}/shipment`, body),

  uploadEvidence: (
    id: string,
    body: { name: string; type: string; base64: string; purpose?: "product" }
  ) =>
    api<{ id: string; hash: string }>(`transactions/${enc(id)}/evidence`, body),

  getEvidenceDownloadUrl: (id: string, fileId: string) =>
    stellarService.getEvidenceDownloadUrl(id, fileId),

  postNote: (id: string, body: PostNoteInput) =>
    api<{ ok: boolean }>(`transactions/${enc(id)}/notes`, body),

  setReturnDelivery: (id: string, body: import("@/types/vpay").ReturnDelivery & { walletAddress: string }) =>
    api<{ ok: boolean }>(`transactions/${enc(id)}/return-delivery`, body),

  requestTermsChange: (token: string, body: { content: string; version: number }) =>
    api<{ ok: boolean }>(`invites/${enc(token)}/terms-request`, body),

  getInviteProductUrl: (token: string, id: string) =>
    `/api/v1/invites/${enc(token)}/products/${enc(id)}`,

  respondToCancellation: (id: string, body: { walletAddress: string; content: string; handover: boolean }) =>
    api<{
      ok: boolean;
      refundQueued?: boolean;
      refund?: { executed: boolean; hash?: string; phase?: string; refunded?: boolean; error?: string } | null;
    }>(`transactions/${enc(id)}/notes`, { ...body, kind: "CancelResponse" }),

  approveCancelRefund: (id: string, body: { walletAddress: string; content?: string }) =>
    api<{
      ok: boolean;
      refundQueued?: boolean;
      refund?: { executed: boolean; hash?: string; phase?: string; refunded?: boolean; error?: string } | null;
      deal: LiveOrder;
    }>(`transactions/${enc(id)}/cancel-refund`, body),

  listCases: () => api<LiveOpsDeal[]>("cases"),

  /* -------------------------------------------------------------------------
   * Admin Portal APIs
   * ----------------------------------------------------------------------- */
  admin: {
    getDashboard: () => api<AdminDashboardOverview>("admin/dashboard"),
    listTransactions: () => api<LiveOpsDeal[]>("admin/transactions"),
    listUsers: () => api<LiveAdminUser[]>("admin/users"),
    updateUserPermission: (body: AdminUserPermissionInput) =>
      api<{ ok: boolean }>("admin/users", body),
    publishPolicy: (body: AdminPolicyUpdateInput) =>
      api<LivePolicy>("admin/policy", body),
    listAlerts: () => api<LiveAlert[]>("admin/alerts"),
    escalateAlert: (body: {
      deal: string;
      revision: number;
      kind: string;
      reason: string;
      action?: "escalate" | "close";
    }) => api<{ ok: boolean }>("admin/alerts", body),
    getAuditLog: () => api<LiveActivity[]>("admin/audit"),
  },

  /* -------------------------------------------------------------------------
   * Legacy Compatibility Wrappers (backed by real /api/v1/* endpoints; zero mock)
   * Used only by unmigrated Phase 2 feature views until rewired to live DTOs.
   * ----------------------------------------------------------------------- */
  async getDashboardStats(): Promise<DashboardStats> {
    const p = await escrowService.getDashboard();
    return {
      totalProtectedVnd: 0,
      activeEscrowCount: p.active,
      pendingInspectionCount: 0,
      openDisputeCount: p.disputes,
      completedSuccessRate: 100,
    };
  },

  async listTransactions(filter?: {
    status?: EscrowStatus;
    role?: "BUYER" | "SELLER";
  }): Promise<EscrowTransaction[]> {
    const deals = await escrowService.listDeals({
      role:
        filter?.role === "BUYER"
          ? "buying"
          : filter?.role === "SELLER"
            ? "selling"
            : undefined,
      phase: mapLegacyStatusToPhase(filter?.status),
    });
    return deals.map(mapOrderOrSummaryToLegacyTx);
  },

  async getTransactionById(id: string): Promise<EscrowTransaction | null> {
    try {
      const order = await escrowService.getDeal(id);
      return mapOrderOrSummaryToLegacyTx(order);
    } catch {
      return null;
    }
  },

  async getTransactionByInviteToken(
    token: string
  ): Promise<EscrowTransaction | null> {
    try {
      const invite = await escrowService.getInvitePreview(token);
      const asset = resolveDealAsset({
        escrowAsset: invite.escrowAsset,
        terms: { asset: invite.asset },
      });
      const amountVnd = parseVndNumberSafe(
        invite.quotedVnd ??
          invite.activeQuote?.priceVnd ??
          invite.amountVnd ??
          invite.indicativeFx?.indicativeVnd
      );
      return {
        id: invite.id,
        code: invite.id,
        inviteToken: token,
        title: invite.title,
        category: `Ký quỹ Stellar (${asset})`,
        description: invite.description || invite.commitments,
        conditionNotes: invite.condition || invite.returnTerms,
        amountVnd,
        escrowFeeVnd: 0,
        feePayer: "BUYER",
        paymentMethod: asset === "USDC" ? "STELLAR_USDC" : "STELLAR_XLM",
        status: "PENDING_BUYER_JOIN",
        inspectionHours: Math.max(1, Math.round(invite.inspection / 3600)),
        seller: {
          id: invite.sellerName,
          name: invite.sellerName,
          phoneMasked: "",
          avatarInitials: invite.sellerName.slice(0, 2).toUpperCase(),
          rating: 5,
          completedDeals: 0,
          stellarAddress: "",
        },
        stellarContractId: stellarService.getContractAddress(),
        stellarRefs: [],
        timeline: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    } catch {
      return null;
    }
  },

  async createTransaction(
    input: CreateEscrowInput
  ): Promise<EscrowTransaction> {
    const me = await escrowService.getMe();
    const walletAddress = me.email
      ? (await stellarService.connectWallet("FREIGHTER", true, { verifiedWallets: me.wallets })).address
      : me.address;
    if (!walletAddress) throw new Error("Hãy chọn ví nhận tiền trong Varial.");
    const isXlm = input.paymentMethod === "STELLAR_XLM";
    const positiveAmount = String(Math.max(1, Math.round(input.amountVnd)));
    const res = await escrowService.createDeal({
      walletAddress,
      requestId: crypto.randomUUID(),
      title: input.title,
      description: input.description,
      quantity: 1,
      condition: input.conditionNotes || "Mới / Đúng mô tả",
      commitments: input.conditionNotes || input.description,
      returnTerms: "Theo chính sách VPay",
      pricingMode: isXlm ? "XLM_FIXED" : "VND_QUOTED",
      escrowAsset: isXlm ? "XLM" : "USDC",
      ...(isXlm ? { amount: positiveAmount } : { amountVnd: positiveAmount }),
      inspection: input.inspectionHours * 3600,
    });
    const order = await escrowService.getDeal(res.id);
    const mapped = mapOrderOrSummaryToLegacyTx(order);
    mapped.inviteToken = res.invitation;
    return mapped;
  },

  async confirmBuyerRelease(txId: string): Promise<EscrowTransaction | null> {
    const [me, deal] = await Promise.all([escrowService.getMe(), escrowService.getDeal(txId)]);
    const wallet = walletForDeal(me, deal);
    if (!wallet) throw new Error("Không tìm thấy ví của giao dịch.");
    await escrowService.invokeAction(txId, wallet, {
      action: "release",
      confirm: true,
    });
    return escrowService.getTransactionById(txId);
  },

  async openDispute(params: {
    txId: string;
    reason: DisputeReason;
    reasonLabel: string;
    summary: string;
    requestedAction: string;
    requestedRefundVnd: number;
  }): Promise<DisputeCase> {
    const [me, deal] = await Promise.all([escrowService.getMe(), escrowService.getDeal(params.txId)]);
    const wallet = walletForDeal(me, deal);
    if (!wallet) throw new Error("Không tìm thấy ví của giao dịch.");
    await escrowService.invokeAction(params.txId, wallet, {
      action: "dispute",
      reason: `${params.reasonLabel}: ${params.summary}`.slice(0, 400),
      request: params.requestedAction,
    });
    const order = await escrowService.getDeal(params.txId);
    return mapOrderToLegacyDispute(order);
  },

  async getDisputeById(id: string): Promise<DisputeCase | null> {
    try {
      const order = await escrowService.getDeal(id);
      return mapOrderToLegacyDispute(order);
    } catch {
      return null;
    }
  },

  async listArbitrationQueue(): Promise<ArbitrationCase[]> {
    const cases = await escrowService.listCases();
    const orders = await Promise.all(
      cases.map((c) => escrowService.getDeal(c.id).catch(() => null))
    );
    return orders
      .filter((o): o is LiveOrder => o !== null)
      .map(mapOrderToLegacyArbitration);
  },

  async getArbitrationCaseById(id: string): Promise<ArbitrationCase | null> {
    try {
      const order = await escrowService.getDeal(id);
      return mapOrderToLegacyArbitration(order);
    } catch {
      return null;
    }
  },

  async submitArbitrationVerdict(params: {
    caseId: string;
    decision: ArbitrationVerdict;
    buyerSharePercent: number;
    sellerSharePercent: number;
    buyerShareMinor?: string;
    rationale: string;
  }): Promise<ArbitrationCase | null> {
    const [me, order] = await Promise.all([
      escrowService.getMe(),
      escrowService.getDeal(params.caseId),
    ]);
    const totalMinor = BigInt(
      order.fundedAmountMinor || order.terms.amount || "0"
    );
    const buyerShare = params.buyerShareMinor
      ? BigInt(params.buyerShareMinor)
      : params.decision === "REFUND_BUYER"
        ? totalMinor
        : params.decision === "RELEASE_SELLER"
          ? 0n
          : (totalMinor * BigInt(Math.round(params.buyerSharePercent * 100))) /
            10000n;

    if (!me.address) throw new Error("Hãy đăng nhập bằng ví trọng tài.");
    await escrowService.invokeAction(params.caseId, me.address, {
      action: "decide",
      revision: order.revision,
      rationale: params.rationale,
      buyerShare: String(buyerShare),
      needsReturn: false,
    });
    const updated = await escrowService.getDeal(params.caseId);
    return mapOrderToLegacyArbitration(updated);
  },

  /* -------------------------------------------------------------------------
   * Decentralized 9-Juror Arbitration & Social Dispute Feed (/api/v1/jury/*)
   * ----------------------------------------------------------------------- */
  jury: {
    getProfile: () => api<JurorProfileDTO>("jury/profile"),

    setReady: (ready: boolean) =>
      api<JurorProfileDTO>("jury/profile/ready", { ready }),

    depositStake: (amountMinor: string, requestId = crypto.randomUUID()) =>
      api<JurorProfileDTO>("jury/stake/deposit", { amountMinor, requestId }),

    withdrawStake: (amountMinor: string, requestId = crypto.randomUUID()) =>
      api<JurorProfileDTO>("jury/stake/withdraw", { amountMinor, requestId }),

    getFeed: async (params?: {
      tab?: JuryFeedTab;
      q?: string;
      limit?: number;
      offset?: number;
    }): Promise<{ items: JuryFeedPostDTO[]; total?: number }> => {
      const qs = new URLSearchParams();
      if (params?.tab) qs.set("tab", params.tab);
      if (params?.q?.trim()) qs.set("q", params.q.trim());
      if (params?.limit != null) qs.set("limit", String(params.limit));
      if (params?.offset != null) qs.set("offset", String(params.offset));
      const suffix = qs.toString() ? `?${qs.toString()}` : "";
      const res = await api<
        | JuryFeedPostDTO[]
        | { items?: JuryFeedPostDTO[]; posts?: JuryFeedPostDTO[]; total?: number }
      >(`jury/feed${suffix}`);
      if (Array.isArray(res)) return { items: res, total: res.length };
      const items = res.items ?? res.posts ?? [];
      return { items, total: res.total ?? items.length };
    },

    engagePost: (postId: string, kind: JuryEngagementKind) =>
      api<{
        ok?: boolean;
        bookmarkCount?: number;
        helpfulCount?: number;
        followCount?: number;
        myEngagements?: JuryEngagementKind[];
      }>(`jury/feed/${enc(postId)}/engage`, { kind }),

    createCase: (input: CreateJuryCaseInput) =>
      api<JuryCaseStatusDTO>("jury/cases", input),

    getCaseStatus: (caseId: string) =>
      api<JuryCaseStatusDTO>(`jury/cases/${enc(caseId)}/status`),

    getInvitations: async (): Promise<JuryInvitationDTO[]> => {
      const res = await api<
        JuryInvitationDTO[] | { items?: JuryInvitationDTO[]; invitations?: JuryInvitationDTO[] }
      >("jury/invitations");
      if (Array.isArray(res)) return res;
      return res.items ?? res.invitations ?? [];
    },

    acceptInvitation: (caseId: string) =>
      api<{ ok?: boolean; caseId?: string; status?: string }>(
        `jury/invitations/${enc(caseId)}/accept`,
        {}
      ),

    declineInvitation: (caseId: string) =>
      api<{ ok?: boolean }>(
        `jury/invitations/${enc(caseId)}/decline`,
        {}
      ),

    getCourtroom: (caseId: string) =>
      api<JuryCourtroomDTO>(`jury/cases/${enc(caseId)}/courtroom`),

    getJuryEvidenceUrl: (caseId: string, evidenceId: string) =>
      `/api/v1/jury/cases/${enc(caseId)}/evidence/${enc(evidenceId)}`,

    preflightVote: (caseId: string, walletAddress?: string) =>
      api<JuryVotePreflightDTO>(
        walletAddress
          ? `jury/cases/${enc(caseId)}/vote/preflight?walletAddress=${enc(walletAddress)}`
          : `jury/cases/${enc(caseId)}/vote/preflight`
      ),

    castVoteOnchain: async (
      caseId: string,
      input: {
        walletAddress: string;
        choice: JurySide;
        salt: string;
        commitmentHash: string;
      }
    ): Promise<JuryVoteSubmitResult> => {
      const prep = await api<JuryVotePrepareResult>(
        `jury/cases/${enc(caseId)}/vote/prepare`,
        {
          walletAddress: input.walletAddress,
          commitmentHash: input.commitmentHash,
        }
      );
      if (!prep.xdr) {
        throw new Error("Không nhận được giao dịch Soroban để ký xác nhận bỏ phiếu.");
      }
      const signedXdr = await stellarService.signTransaction(
        prep.xdr,
        input.walletAddress
      );
      const res = await api<JuryVoteSubmitResult>(
        `jury/cases/${enc(caseId)}/vote/submit`,
        {
          walletAddress: input.walletAddress,
          hash: prep.hash,
          signedXdr,
          choice: input.choice,
          salt: input.salt,
          commitmentHash: input.commitmentHash,
        }
      );
      if (res.status === "Failed") {
        throw new ApiFailure(
          409,
          "Giao dịch ký xác nhận bỏ phiếu bị mạng Stellar từ chối.",
          res.errorCode || "SIMULATION_FAILED",
          res as unknown as Record<string, unknown>
        );
      }
      return res;
    },

    claimReward: async (
      caseId: string,
      walletAddress: string
    ): Promise<JuryClaimSubmitResult> => {
      const prep = await api<JuryClaimPrepareResult>(
        `jury/cases/${enc(caseId)}/claim/prepare`,
        { walletAddress }
      );
      if (!prep.xdr) {
        throw new Error("Không nhận được giao dịch Soroban để nhận thưởng.");
      }
      const signedXdr = await stellarService.signTransaction(
        prep.xdr,
        walletAddress
      );
      const res = await api<JuryClaimSubmitResult>(
        `jury/cases/${enc(caseId)}/claim/submit`,
        {
          walletAddress,
          hash: prep.hash,
          signedXdr,
        }
      );
      if (res.status === "Failed") {
        throw new ApiFailure(
          409,
          "Giao dịch nhận thưởng về ví bị mạng Stellar từ chối.",
          res.errorCode || "SIMULATION_FAILED",
          res as unknown as Record<string, unknown>
        );
      }
      return res;
    },

    commitVote: (
      caseId: string,
      body: { commitmentHash: string; choice?: JurySide; salt?: string }
    ) =>
      api<{
        ok?: boolean;
        committedAt?: number;
        commitmentHash?: string;
        caseStatus?: string;
        autoTallied?: boolean;
      }>(`jury/cases/${enc(caseId)}/commit-vote`, body),

    revealVote: (
      caseId: string,
      body?: { choice?: JurySide; salt?: string }
    ) =>
      api<{ ok?: boolean; status?: string; winnerSide?: JurySide | null }>(
        `jury/cases/${enc(caseId)}/reveal`,
        body ?? {}
      ),

    getHistory: async (): Promise<JuryHistoryItemDTO[]> => {
      const res = await api<
        JuryHistoryItemDTO[] | { items?: JuryHistoryItemDTO[]; history?: JuryHistoryItemDTO[] }
      >("jury/history");
      if (Array.isArray(res)) return res;
      return res.items ?? res.history ?? [];
    },
  },
};
