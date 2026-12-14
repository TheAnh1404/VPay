export type UserRole = "BUYER" | "SELLER" | "ARBITRATOR";
export type PortalRole = UserRole | "ADMIN";

/**
 * Canonical 15-phase lifecycle from the live VPay backend & Soroban contract.
 */
export type EscrowPhase =
  | "AwaitingBuyer"
  | "Reserved"
  | "Processing"
  | "CancelPending"
  | "Funded"
  | "Shipped"
  | "Inspecting"
  | "Disputed"
  | "ReturnRequired"
  | "ReturnInspect"
  | "ReturnDisputed"
  | "Released"
  | "Refunded"
  | "Split"
  | "Cancelled";

export type IntentStatus =
  | "Prepared"
  | "Submitted"
  | "Confirmed"
  | "Failed"
  | "Expired"
  | "RecoveryRequired";

export type ShipmentLeg = "outbound" | "return";

export type ShipmentLegStatus =
  | "Declared"
  | "Accepted"
  | "InTransit"
  | "Delivered"
  | "Failed"
  | "Lost"
  | "Conflict"
  | "NoHandover";

export type NoteKind =
  | "Response"
  | "InternalNote"
  | "EvidenceRequest"
  | "DraftDecision"
  | "AcceptAssignment"
  | "DeclineAssignment";

export type AlertState = "Open" | "Escalated" | "Closed";

export type SorobanAction =
  | "fund"
  | "request_cancel"
  | "release"
  | "dispute"
  | "assign"
  | "decide";

export type StellarNetwork = "TESTNET" | "PUBLIC";
export type EscrowAsset = "USDC" | "XLM";
export type PricingMode = "USDC_FIXED" | "VND_QUOTED" | "XLM_FIXED";

export type PreflightErrorCode =
  | "BUYER_NOT_ASSIGNED"
  | "RESERVATION_EXPIRED"
  | "PENDING_TX_IN_FLIGHT"
  | "QUOTE_REQUIRED"
  | "QUOTE_EXPIRED"
  | "ACCOUNT_NOT_FOUND_BUYER"
  | "ACCOUNT_NOT_FOUND_SELLER"
  | "TRUSTLINE_MISSING_BUYER"
  | "TRUSTLINE_UNAUTHORIZED_BUYER"
  | "TRUSTLINE_MISSING_SELLER"
  | "TRUSTLINE_UNAUTHORIZED_SELLER"
  | "TRUSTLINE_LIMIT_SELLER"
  | "ISSUER_MISMATCH"
  | "INSUFFICIENT_USDC"
  | "ESCROW_CONTRACT_UNAVAILABLE"
  | "INSUFFICIENT_XLM_RESERVE_OR_FEE";

export interface ContractRegistryEntry {
  contractId: string;
  assetCode: EscrowAsset;
  assetType: "native" | "credit_alphanum4";
  issuer: string | null;
  tokenContractId: string;
  decimals: number;
  status: "active" | "legacy_read_only";
}

export interface FxSourceQuote {
  name: string;
  rate: string;
  fetchedAt: number;
}

export interface QuoteDTO {
  id: string;
  deal: string;
  termsVersion: number;
  termsHash: string;
  bindingHash: string;
  priceVnd: string;
  fxRateNum: string;
  fxRateDen: string;
  fxRateDisplay: string;
  spreadBps: number;
  rawUsdcMinor: string;
  roundedUsdcMinor: string;
  roundingMode: "CEIL" | string;
  sources: FxSourceQuote[];
  fetchedAt: number;
  expiresAt: number;
  status: "Active" | "Locked" | "Expired" | "Superseded" | "Funded" | string;
}

export interface IndicativeFx {
  vndPerUsdc: string;
  indicativeVnd: string | null;
  indicativeUsdcMinor?: string | null;
  fxRateNum?: string;
  fxRateDen?: string;
  source: string;
  fetchedAt: number;
}

/* ---------------------------------------------------------------------------
 * Live Backend & Soroban API DTOs (apps/api/lib/*)
 * ------------------------------------------------------------------------- */

export interface HealthInfo {
  service: string;
  network: StellarNetwork;
  logistics: string;
  storage: number;
}

export interface IdentityVerification {
  enabled: boolean;
  status: "NOT_STARTED" | "PENDING" | "VERIFIED" | "REJECTED";
  updatedAt: number | null;
  url?: string;
}

export interface AdminIdentityVerification {
  id: string;
  name: string;
  status: IdentityVerification["status"];
  updatedAt: number;
}

export interface LiveUser {
  tradingRestricted?: boolean;
  address: string | null;
  wallets?: string[];
  name: string;
  email?: string;
  emailVerified?: boolean;
  emailDeliveryEnabled?: boolean;
  admin: boolean;
  resolver: number;
  disabled: number;
  network?: StellarNetwork;
}


export interface LiveTerms {
  title: string;
  amount: string; // 7-decimal minor units as decimal string
  inspection: number; // Seconds
  quantity: number;
  commitments: string;
  returnTerms: string;
  description?: string;
  condition?: string;
  ship_window: number; // Seconds
  return_window: number; // Seconds
  asset?: EscrowAsset | string;
  escrowAsset?: EscrowAsset | string;
  escrowIssuer?: string | null;
  tokenContract?: string | null;
  contractId?: string | null;
  decimals?: number;
  pricingMode?: PricingMode | string;
  displayCurrency?: string;
  amountVnd?: string | null;
  fee?: string;
  network?: StellarNetwork;
}

export interface LiveDealSummary {
  inviteRestricted?: boolean;
  id: string;
  phase: EscrowPhase | string;
  revision: number;
  version: number;
  hash: string;
  terms: LiveTerms;
  buyer: string | null;
  seller: string;
  assigned: string | null;
  deadline: number; // Unix seconds
  reserved_until: number; // Unix seconds
  created: number; // Unix seconds
  checked: number; // Unix seconds
  contract: string | null;
  escrowAsset?: EscrowAsset | string;
  escrowIssuer?: string | null;
  tokenContract?: string | null;
  pricingMode?: PricingMode | string;
  displayCurrency?: string;
  amountMinor?: string | null;
  quotedVnd?: string | null;
  fundedAmountMinor?: string | null;
  buyerUnclaimedMinor?: string | null;
  sellerUnclaimedMinor?: string | null;
  payoutCheckedLedger?: number | null;
  quoteId?: string | null;
  activeQuote?: QuoteDTO | null;
  indicativeFx?: IndicativeFx | null;
}

export interface LiveReceipt {
  hash: string;
  action: SorobanAction | string;
  status: IntentStatus | string;
  created: number; // Unix seconds
  deal?: string;
}

export interface LiveLedgerReceipt {
  revision: number;
  phase: EscrowPhase | string;
  hash: string;
  ledger: number;
  at: number; // Unix seconds
}

export interface LiveActivity {
  id: number;
  deal: string | null;
  actor: string;
  kind: string;
  at: number; // Unix seconds
  body: string; // JSON string payload
  scope: "parties" | "staff" | string;
}

export interface LiveShipment {
  leg: ShipmentLeg | string;
  tracking: string;
  status: ShipmentLegStatus | string;
  last_at: number; // Unix seconds
  provider?: "simulated" | "relay";
}

export interface LiveEvidence {
  id: string;
  name: string;
  hash: string; // SHA-256 hex
  actor: string;
  at: number; // Unix seconds
}

export interface JuryVerdictSettlementPayload {
  action?: "decide" | string;
  buyerShare: string;
  needsReturn: boolean;
  returnFeePayer?: "buyer" | "seller" | null;
  rationale?: string;
}

export interface DealJuryVerdictSummary {
  caseId: string;
  status?: JuryCaseStatus | string;
  winnerSide: JurySide | string;
  buyerVotes: number;
  sellerVotes: number;
  settlementAction: "RELEASE_TO_SELLER" | "PENDING_RETURN" | "REFUND_TO_BUYER" | string;
  settlementStatus: "PENDING" | "APPLIED" | "PENDING_ONCHAIN_EXECUTION" | string;
  settlementPayload?: JuryVerdictSettlementPayload | string | null;
  resolvedAt?: number | null;
}

export interface LiveOrder extends LiveDealSummary {
  financial: {
    asset?: EscrowAsset | string;
    issuer?: string | null;
    decimals?: number;
    network?: StellarNetwork;
    lockedMinor?: string;
    expectedSellerMinor?: string;
    paidBuyerMinor?: string;
    paidSellerMinor?: string;
    allocatedBuyerMinor?: string;
    allocatedSellerMinor?: string;
    buyerUnclaimedMinor?: string | null;
    sellerUnclaimedMinor?: string | null;
    payoutCheckedLedger?: number | null;
    lockedStroops: string;
    paidBuyerStroops: string;
    paidSellerStroops: string;
    expectedSellerStroops: string;
    payment: string;
  };
  receipts: LiveReceipt[];
  ledgerReceipts: LiveLedgerReceipt[];
  shipments: LiveShipment[];
  returnDelivery?: ReturnDelivery | null;
  evidence: LiveEvidence[];
  history: LiveActivity[];
  termsHistory: Array<{ version: number; hash: string; body: string }>;
  acceptances: Array<{ version: number; buyer: string; accepted: number }>;
  juryCase?: DealJuryVerdictSummary | null;
  settlementPayload?: JuryVerdictSettlementPayload | string | null;
}

export interface ReturnDelivery {
  recipient: string;
  address: string;
  phone: string;
}

export interface LiveInvitePreview extends LiveTerms {
  id: string;
  sellerName: string;
  asset: string;
  network: StellarNetwork;
  fee: string;
  version: number;
  hash: string;
  escrowAsset?: EscrowAsset | string;
  escrowIssuer?: string | null;
  tokenContract?: string | null;
  pricingMode?: PricingMode | string;
  displayCurrency?: string;
  amountMinor?: string | null;
  quotedVnd?: string | null;
  activeQuote?: QuoteDTO | null;
  indicativeFx?: IndicativeFx | null;
}

export interface LiveInviteTerms extends LiveInvitePreview {
  productFiles?: Array<Omit<LiveEvidence, "actor">>;
  sellerCompletedDeals?: number;
  ownOffer?: boolean;
  buyerWallet?: string | null;
}

export interface AssetPortfolioTotal {
  asset: EscrowAsset | string;
  issuer: string | null;
  decimals: number;
  buyerLockedMinor: string;
  sellerExpectedMinor: string;
}

export interface LivePortfolio {
  buyerLockedStroops: string;
  sellerExpectedStroops: string;
  active: number;
  disputes: number;
  buying: number;
  selling: number;
  totalsByAsset?: Record<string, AssetPortfolioTotal>;
}

export interface AssetWalletBalance {
  asset: EscrowAsset | string;
  issuer: string | null;
  decimals: number;
  decimalsDisplay?: number;
  trustlineExists?: boolean;
  trustlineAuthorized?: boolean;
  limitMinor?: string;
  receivingRoomMinor?: string;
  walletMinor: string;
  spendableMinor: string;
  minReserveMinor?: string;
  buyerLockedMinor: string;
  sellerExpectedMinor: string;
}

export interface LiveWalletOverview {
  address?: string;
  exists?: boolean;
  network: StellarNetwork;
  asset: string;
  walletBalanceXlm: string;
  walletBalanceXlmStroops?: string;
  xlmMinReserveStroops?: string;
  xlmSpendableStroops?: string;
  usdcIssuer?: string;
  usdcTrustlineExists?: boolean;
  usdcTrustlineAuthorized?: boolean;
  wrongIssuerUsdcCount?: number;
  changeTrustReserveStroops?: string;
  estimatedFeeStroops?: string;
  walletBalanceUsdc?: string;
  walletBalanceUsdcMinor?: string;
  buyerLockedStroops: string;
  sellerExpectedStroops: string;
  balancesByAsset?: {
    XLM?: AssetWalletBalance;
    USDC?: AssetWalletBalance;
    [key: string]: AssetWalletBalance | undefined;
  };
}

export interface LivePolicy {
  network?: StellarNetwork;
  networkPassphrase?: string;
  asset?: string;
  fee?: string;
  demo?: boolean;
  version: number;
  inspection: number;
  ship_window: number;
  return_window: number;
  reserve: number;
  invite: number;
  review: number;
  usdcIssuer?: string;
  usdcTokenContract?: string;
  usdcActive?: boolean;
  xlmActive?: boolean;
  activeContractId?: string;
  registryError?: string | null;
  readiness?: {
    hasActiveContract: boolean;
    hasUsdcContract: boolean;
    hasXlmContract: boolean;
    hasAdminAddress: boolean;
    hasCoordinatorSigner: boolean;
  };
  contracts?: ContractRegistryEntry[];
  fx?: {
    quoteTtlSeconds: number;
    spreadBps: number;
    maxSlippageBps: number;
    mode: "live" | "demo" | string;
    vndPerUsdc?: string;
    fxRateNum?: string;
    fxRateDen?: string;
    fetchedAt?: number;
    sources?: FxSourceQuote[];
  };
}

export type LiveOpsDeal = Pick<
  LiveDealSummary,
  "id" | "phase" | "revision" | "deadline" | "assigned" | "checked"
> & { reviewDue?: number | null };

export interface LiveAlert {
  canClose?: boolean;
  deal: string;
  revision: number;
  kind: string;
  state: AlertState | string;
  owner: string;
  due: number;
}

export interface LiveAdminUser {
  address: string;
  name: string;
  resolver: number;
  disabled: number;
}

export interface AdminDashboardOverview {
  network: StellarNetwork;
  logistics: string;
  totals: Array<{ phase: string; n: number }>;
  lockedTotals?: Array<{ asset: EscrowAsset; issuer: string | null; amountMinor: string }>;
  alerts: number;
  pilotFunnel?: {
    opened: number;
    reserved: number;
    signed: number;
    confirmed: number;
    interrupted: number;
  };
}

export interface CreateLiveDealInput {
  walletAddress?: string;
  requestId: string;
  title: string;
  description: string;
  quantity: number;
  condition: string;
  commitments: string;
  returnTerms: string;
  pricingMode?: PricingMode;
  escrowAsset?: EscrowAsset;
  amount?: string; // 7-decimal minor units string for USDC_FIXED / XLM_FIXED
  amountVnd?: string; // Integer VND string for VND_QUOTED
  maxSlippageBps?: number;
  inspection?: number;
  ship_window?: number;
}

export interface UpdateLiveTermsInput {
  walletAddress?: string;
  version: number;
  title: string;
  description: string;
  quantity: number;
  condition: string;
  commitments: string;
  returnTerms: string;
  pricingMode?: PricingMode;
  escrowAsset?: EscrowAsset;
  amount?: string; // 7-decimal minor units string
  amountVnd?: string; // Integer VND string
  maxSlippageBps?: number;
  inspection?: number;
  ship_window?: number;
}

export interface DealListFilter {
  role?: "buying" | "selling" | "";
  phase?: EscrowPhase | string;
  from?: number;
  to?: number;
  id?: string;
  cases?: boolean;
  limit?: number;
  offset?: number;
}

export type PrepareActionCommand =
  | { action: "fund"; version: number; hash: string; quoteId?: string }
  | { action: "request_cancel" }
  | { action: "release"; confirm: true }
  | { action: "claim" }
  | { action: "dispute"; reason: string; request: string }
  | { action: "assign"; resolver: string }
  | {
      action: "decide";
      revision: number;
      rationale: string;
      buyerShare: string;
      needsReturn: boolean;
      proposalId?: string;
      returnFeePayer?: "buyer" | "seller";
    };

export interface PreparedIntent {
  hash: string;
  xdr?: string;
  status: IntentStatus | string;
  expires?: number;
  feeStroops?: string;
  quoteId?: string;
  quoteExpiresAt?: number;
}

export interface SubmitTxResult {
  hash: string;
  status: IntentStatus | string;
  errorCode?: string;
  errorResultXdr?: string;
}

export interface PreflightResult {
  ok: boolean;
  errorCode: PreflightErrorCode | null;
  message: string;
  asOfLedger: number | null;
  escrowAsset: EscrowAsset | string;
  escrowIssuer: string | null;
  tokenContract: string | null;
  contractId: string;
  pricingMode: PricingMode | string;
  requiredAmountMinor: string | null;
  quote: QuoteDTO | null;
  estimatedFeeStroops: string;
  changeTrustReserveStroops: string;
  requiredXlmStroops?: string;
  buyer: {
    address: string | null;
    exists: boolean;
    hasTrustline: boolean;
    trustlineAuthorized: boolean;
    usdcBalanceMinor: string;
    usdcSpendableMinor: string;
    xlmBalanceStroops: string;
    xlmMinReserveStroops: string;
    xlmSpendableStroops: string;
    wrongIssuerUsdcCount: number;
  };
  seller: {
    address: string;
    exists: boolean;
    hasTrustline: boolean;
    trustlineAuthorized: boolean;
    usdcReceivingRoomMinor: string;
  };
}

export interface TrustlinePrepareResult {
  hash: string;
  xdr: string;
  expires: number;
  assetCode: string;
  assetIssuer: string;
  reserveImpactStroops: string;
  feeStroops: string;
}

export interface TrustlineSubmitResult {
  hash: string;
  status: "Confirmed" | "Submitted" | "Failed" | string;
  ledger?: number;
  errorResultXdr?: string;
}

export interface DeclareShipmentResult {
  leg: ShipmentLeg;
  tracking: string;
  binding: string;
  provider: string;
}

export interface PostNoteInput {
  kind: NoteKind;
  content: string;
  target?: "buyer" | "seller";
  due?: number;
}

export interface AdminUserPermissionInput {
  address: string;
  permission: "account" | "resolver";
  enabled: boolean;
  reason: string;
}

export interface AdminPolicyUpdateInput {
  inspection?: number;
  ship_window?: number;
  return_window?: number;
  reserve?: number;
  invite?: number;
  review?: number;
}

/* ---------------------------------------------------------------------------
 * Legacy & Shared UI Types (kept for incremental migration of feature views)
 * ------------------------------------------------------------------------- */

export type EscrowStatus =
  | "DRAFT"
  | "PENDING_BUYER_JOIN"
  | "AWAITING_PAYMENT"
  | "ESCROW_LOCKED"
  | "SHIPPING"
  | "INSPECTION_72H"
  | "DISPUTED"
  | "ARBITRATION_REVIEW"
  | "COMPLETED"
  | "REFUNDED"
  | "CANCELLED";

export type PaymentMethod = "VIETQR_VND" | "STELLAR_USDC" | "STELLAR_XLM";

export type DisputeReason =
  | "ITEM_NOT_RECEIVED"
  | "NOT_AS_DESCRIBED"
  | "DAMAGED_IN_TRANSIT"
  | "COUNTERFEIT"
  | "MISSING_ACCESSORIES"
  | "OTHER";

export type DisputeStatus =
  | "OPEN"
  | "EVIDENCE_COLLECTION"
  | "UNDER_ARBITRATION"
  | "RESOLVED_BUYER_REFUND"
  | "RESOLVED_SELLER_RELEASE"
  | "RESOLVED_SPLIT"
  | "CLOSED";

export type ArbitrationVerdict =
  | "REFUND_BUYER"
  | "RELEASE_SELLER"
  | "SPLIT_FUNDS";

export type EvidenceType =
  | "IMAGE"
  | "VIDEO"
  | "UNBOXING_VIDEO"
  | "INVOICE"
  | "SHIPPING_RECEIPT"
  | "CHAT_LOG";

export interface VPayParticipant {
  id: string;
  name: string;
  phoneMasked: string;
  email?: string;
  avatarInitials: string;
  rating: number;
  completedDeals: number;
  stellarAddress: string;
}

export interface StellarTxRef {
  hash: string;
  contractId: string;
  network: StellarNetwork;
  ledger?: number;
  method:
    | "create_escrow"
    | "fund_escrow"
    | "mark_shipped"
    | "confirm_delivery"
    | "open_dispute"
    | "resolve_dispute";
  timestamp: string;
  explorerUrl: string;
}

export interface StellarWalletState {
  connected: boolean;
  provider: "FREIGHTER" | "ALBEDO" | "PASSKEY_SMART_WALLET" | null;
  address: string | null;
  network: StellarNetwork;
  xlmBalance: number | null;
  usdcBalance: number | null;
}

export interface BankAccountInfo {
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
}

export interface VietQrPaymentInfo {
  qrCodeContent: string;
  qrImagePlaceholder: string;
  bank: BankAccountInfo;
  transferContent: string;
  amountVnd: number;
  escrowFeeVnd: number;
  totalPayableVnd: number;
  usdcEquivalent: number;
  exchangeRateVndPerUsdc: number;
  expiresAt: string;
}

export interface ShipmentInfo {
  carrier: string;
  trackingCode: string;
  shippedAt?: string;
  estimatedDeliveryAt?: string;
  deliveredAt?: string;
  originCity: string;
  destinationCity: string;
  packagingPhotoUrl?: string;
  trackingCheckpoints: Array<{
    title: string;
    location: string;
    timestamp: string;
    completed: boolean;
  }>;
}

export interface InspectionWindow {
  startedAt: string;
  expiresAt: string;
  durationHours: number;
  checklist: Array<{
    id: string;
    label: string;
    checked: boolean;
  }>;
  buyerNote?: string;
}

export interface TimelineEvent {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  actor: "BUYER" | "SELLER" | "SYSTEM" | "ARBITRATOR" | "STELLAR_CONTRACT";
  stellarTxHash?: string;
  status?: "completed" | "active" | "pending" | "danger";
}

export interface EvidenceItem {
  id: string;
  submittedBy: "BUYER" | "SELLER";
  submitterName: string;
  type: EvidenceType;
  title: string;
  description: string;
  fileUrl: string;
  fileSizeLabel: string;
  sha256Hash: string;
  uploadedAt: string;
  verifiedOnChain: boolean;
}

export interface EscrowTransaction {
  id: string;
  code: string;
  inviteToken: string;
  title: string;
  category: string;
  description: string;
  conditionNotes: string;
  amountVnd: number;
  escrowFeeVnd: number;
  feePayer: "BUYER" | "SELLER" | "SPLIT";
  paymentMethod: PaymentMethod;
  status: EscrowStatus;
  inspectionHours: number;
  seller: VPayParticipant;
  buyer?: VPayParticipant;
  vietQr?: VietQrPaymentInfo;
  shipment?: ShipmentInfo;
  inspection?: InspectionWindow;
  stellarContractId: string;
  stellarRefs: StellarTxRef[];
  timeline: TimelineEvent[];
  disputeId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DisputeCase {
  id: string;
  code: string;
  transactionId: string;
  transactionCode: string;
  transactionTitle: string;
  amountVnd: number;
  reason: DisputeReason;
  reasonLabel: string;
  status: DisputeStatus;
  openedBy: "BUYER" | "SELLER";
  summary: string;
  requestedAction: string;
  requestedRefundVnd: number;
  evidence: EvidenceItem[];
  messages: Array<{
    id: string;
    senderRole: "BUYER" | "SELLER" | "ARBITRATOR" | "SYSTEM";
    senderName: string;
    content: string;
    timestamp: string;
  }>;
  responseDeadlineAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ArbitrationCase {
  id: string;
  caseNumber: string;
  disputeId: string;
  transactionId: string;
  transactionCode: string;
  title: string;
  category: string;
  amountVnd: number;
  priority: "HIGH" | "MEDIUM" | "LOW";
  slaRemainingHours: number;
  assignedArbitrator: {
    id: string;
    name: string;
    badgeCode: string;
    stellarAddress: string;
  };
  dispute: DisputeCase;
  transaction: EscrowTransaction;
  aiEvidenceScore?: {
    buyerConsistency: number;
    sellerConsistency: number;
    summaryNote: string;
  };
  verdict?: {
    decision: ArbitrationVerdict;
    buyerSharePercent: number;
    sellerSharePercent: number;
    rationale: string;
    decidedAt: string;
    stellarTxHash: string;
  };
}

export interface DashboardStats {
  totalProtectedVnd: number;
  activeEscrowCount: number;
  pendingInspectionCount: number;
  openDisputeCount: number;
  completedSuccessRate: number;
}

export interface CreateEscrowInput {
  title: string;
  category: string;
  description: string;
  conditionNotes: string;
  amountVnd: number;
  feePayer: "BUYER" | "SELLER" | "SPLIT";
  inspectionHours: number;
  sellerBank: BankAccountInfo;
  paymentMethod: PaymentMethod;
  buyerPhoneOrEmail?: string;
}

export interface HowItWorksStep {
  step: number;
  code: string;
  title: string;
  actor: string;
  summary: string;
  protectionHighlight: string;
  stellarAction: string;
}

export interface PricingTier {
  id: string;
  name: string;
  rangeLabel: string;
  feeRateLabel: string;
  minFeeVnd: number;
  description: string;
  features: string[];
  recommended?: boolean;
}

export interface FaqItem {
  id: string;
  category: "ESCROW" | "VIETQR" | "INSPECTION" | "DISPUTE" | "STELLAR";
  categoryLabel: string;
  question: string;
  answer: string;
}

export interface PolicyDocument {
  id: string;
  slug: string;
  title: string;
  version: string;
  updatedAt: string;
  summary: string;
  sections: Array<{
    heading: string;
    body: string;
  }>;
}

export interface VPayAccountProfile {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: PortalRole;
  kycLevel: "LEVEL_1" | "LEVEL_2" | "ARBITRATOR_VERIFIED";
  kycStatusLabel: string;
  defaultBank: BankAccountInfo;
  linkedWallet: StellarWalletState;
  twoFactorEnabled: boolean;
  passkeyCount: number;
  createdAt: string;
}

export interface SecuritySession {
  id: string;
  deviceName: string;
  location: string;
  ipMasked: string;
  lastActiveAt: string;
  current: boolean;
}

export type LifecycleNodeStatus =
  | "completed"
  | "active"
  | "pending"
  | "branch_triggered"
  | "danger";

export interface EscrowLifecycleStep {
  stepNumber: number;
  id: string;
  title: string;
  subtitle: string;
  actorLabel: string;
  escrowStatuses: Array<EscrowStatus | EscrowPhase>;
  stellarMethod?: StellarTxRef["method"];
  slaLabel?: string;
}

export interface EscrowLifecycleBranch {
  id: string;
  code: string;
  group:
    | "CANCEL_EXPIRE"
    | "DISPUTE_NEGOTIATION"
    | "ARBITRATION_VERDICT"
    | "RETURN_SECONDARY";
  groupLabel: string;
  fromStepNumber: number;
  title: string;
  triggerCondition: string;
  outcome: string;
  severity: "info" | "warning" | "danger" | "emerald";
}

export interface ReturnShipmentCase {
  id: string;
  disputeId: string;
  disputeCode: string;
  transactionId: string;
  transactionCode: string;
  transactionTitle: string;
  amountVnd: number;
  status:
    | "AWAITING_BUYER_SHIPMENT"
    | "IN_TRANSIT_TO_SELLER"
    | "SELLER_INSPECTING"
    | "ACCEPTED_REFUNDED"
    | "SECONDARY_DISPUTE";
  carrier: string;
  trackingCode: string;
  returnAddress: string;
  shippedAt?: string;
  deliveredAt?: string;
  inspectionDeadlineAt: string;
  buyerPackagingHash?: string;
  sellerInspectionNotes?: string;
  checklist: Array<{
    id: string;
    label: string;
    passed: boolean | null;
  }>;
}

export interface SecondaryDisputeRecord {
  id: string;
  disputeId: string;
  returnId: string;
  transactionCode: string;
  openedBy: "SELLER";
  reason: string;
  claimedDamageVnd: number;
  status: "UNDER_ARBITRATION" | "RESOLVED_COMPENSATION";
  evidenceCount: number;
  createdAt: string;
}

export interface FinanceLedgerItem {
  id: string;
  referenceCode: string;
  transactionId: string;
  transactionCode: string;
  transactionTitle: string;
  type:
    | "ESCROW_DEPOSIT"
    | "SELLER_PAYOUT"
    | "BUYER_REFUND"
    | "PLATFORM_FEE"
    | "SPLIT_SETTLEMENT";
  direction: "INFLOW" | "OUTFLOW" | "LOCKED";
  amountVnd: number;
  feeVnd: number;
  netVnd: number;
  usdcEquivalent: number;
  channel: "VIETQR_BANK" | "STELLAR_USDC";
  bankAccountMasked?: string;
  status: "COMPLETED" | "LOCKED_IN_ESCROW" | "PROCESSING" | "RECONCILED";
  stellarTxHash: string;
  createdAt: string;
}

export interface EscrowReceiptRecord {
  id: string;
  receiptNumber: string;
  ledgerId: string;
  transactionId: string;
  transactionCode: string;
  transactionTitle: string;
  payerName: string;
  payeeName: string;
  grossAmountVnd: number;
  feeAmountVnd: number;
  netAmountVnd: number;
  usdcEquivalent: number;
  bankRefCode: string;
  stellarTxHash: string;
  stellarContractId: string;
  issuedAt: string;
  sha256Seal: string;
}

export type NotificationCategory =
  | "ESCROW"
  | "SHIPPING"
  | "DISPUTE"
  | "FINANCE"
  | "SECURITY"
  | "SYSTEM";

export type NotificationPriority = "NORMAL" | "HIGH" | "URGENT";

export interface VPayNotification {
  id: string;
  deal: string | null;
  category: NotificationCategory;
  kind: string;
  priority: NotificationPriority;
  title: string;
  message: string;
  href: string;
  metadata?: Record<string, unknown>;
  read: boolean;
  readAt: number | null;
  createdAt: number;
}

export interface NotificationInboxResponse {
  items: VPayNotification[];
  unreadCount: number;
  urgentCount: number;
  total: number;
  hasMore: boolean;
}

export interface NotificationUnreadSummary {
  unreadCount: number;
  urgentCount: number;
}

export interface NotificationPreferences {
  updates: boolean;
  deadlines: boolean;
  emailVerified: boolean;
  deliveryEnabled: boolean;
  channels: {
    email: boolean;
    inAppToast: boolean;
    browserPush: boolean;
  };
  categories: {
    escrow: boolean;
    shipping: boolean;
    dispute: boolean;
    deadlines: boolean;
    security: boolean;
  };
}

export interface MailDeliveryRow {
  id: string;
  deal?: string | null;
  category?: string | null;
  kind?: string | null;
  purpose?: string | null;
  phase?: string | null;
  email?: string | null;
  attempts: number;
  sent_at: number | null;
  next_attempt: number;
  expires: number;
  subject?: string | null;
  last_error?: string | null;
}

export interface MailDeliveryOverview {
  transactionMail: MailDeliveryRow[];
  accountMail: MailDeliveryRow[];
}

export interface UserSettingsPreferences {
  notifyEmail: boolean;
  notifyZaloSms: boolean;
  notifyPushBrowser: boolean;
  autoConfirmReminderHours: number;
  preferredPaymentMethod: PaymentMethod;
  showUsdcEquivalent: boolean;
  compactTables: boolean;
}

export interface ArbitrationHistoryEntry {
  id: string;
  caseNumber: string;
  disputeCode: string;
  transactionCode: string;
  title: string;
  amountVnd: number;
  decision: ArbitrationVerdict;
  buyerSharePercent: number;
  sellerSharePercent: number;
  arbitratorName: string;
  multiSigSignatures: string[];
  stellarTxHash: string;
  decidedAt: string;
}

export interface AdminSystemMetrics {
  gmv30dVnd: number;
  totalLockedEscrowVnd: number;
  activeTransactionsCount: number;
  pendingReconciliationCount: number;
  activeDisputesCount: number;
  avgSettlementSeconds: number;
  stellarRpcLatencyMs: number;
  vietQrSuccessRate: number;
}

export interface AdminUserRecord {
  id: string;
  name: string;
  email: string;
  phoneMasked: string;
  role: PortalRole;
  kycStatus: "VERIFIED" | "PENDING" | "RESTRICTED";
  totalVolumeVnd: number;
  completedDeals: number;
  disputeRatePercent: number;
  joinedAt: string;
}

export interface AdminReconciliationItem {
  id: string;
  bankTxRef: string;
  transactionCode: string;
  bankName: string;
  amountVnd: number;
  usdcLocked: number;
  matchedStatus: "MATCHED" | "PENDING_REVIEW" | "MISMATCH";
  receivedAt: string;
  stellarTxHash?: string;
}

export interface AdminShippingMonitorItem {
  id: string;
  carrier: string;
  trackingCode: string;
  transactionCode: string;
  routeLabel: string;
  status: "IN_TRANSIT" | "DELIVERED" | "DELAY_ALERT" | "RETURN_IN_TRANSIT";
  lastSyncAt: string;
  webhookHealthy: boolean;
}

export interface AdminArbitratorMember {
  id: string;
  name: string;
  badgeCode: string;
  specialty: string;
  activeCases: number;
  resolvedCases: number;
  slaCompliancePercent: number;
  stellarSignerAddress: string;
  status: "ONLINE" | "BUSY" | "OFFLINE";
}

export interface StellarContractTelemetry {
  network: StellarNetwork;
  contractId: string;
  rpcEndpoint: string;
  latestLedger: number;
  escrowCountOnChain: number;
  lockedUsdcReserve: number;
  relayerBalanceXlm: number;
  multiSigThreshold: string;
  recentEvents: Array<{
    id: string;
    method: StellarTxRef["method"];
    ledger: number;
    txHash: string;
    status: "SUCCESS" | "PENDING";
    timestamp: string;
  }>;
}

export interface AdminAuditLogEntry {
  id: string;
  actor: string;
  actorRole: PortalRole | "SYSTEM";
  action: string;
  target: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  ipAddress: string;
  timestamp: string;
}

export interface AdminSystemConfig {
  defaultInspectionHours: number;
  platformFeePercent: number;
  minFeeVnd: number;
  vietQrExpiryMinutes: number;
  arbitrationSlaHours: number;
  autoReleaseOnExpiry: boolean;
  maintenanceMode: boolean;
}

export type StateDisplayVariant =
  | "empty"
  | "error"
  | "setup"
  | "loading"
  | "offline"
  | "expired"
  | "forbidden"
  | "not_found"
  | "403"
  | "404";

/* ---------------------------------------------------------------------------
 * Decentralized 9-Juror Arbitration & Social Dispute Feed DTOs (/api/v1/jury/*)
 * ------------------------------------------------------------------------- */

export type JuryCaseStatus =
  | "Open"
  | "Juror_Selection"
  | "Voting_Hidden"
  | "Tallying"
  | "Resolved"
  | "Timeout_Reassign";

export type JurySide = "BUYER" | "SELLER";

export type JuryClaimStatus =
  | "NONE"
  | "LOCKED"
  | "CLAIMABLE"
  | "CLAIMED"
  | "SLASHED";

export type JuryAssignmentStatus =
  | "INVITED"
  | "ACCEPTED"
  | "DECLINED"
  | "EXPIRED"
  | "COMMITTED"
  | "TIMED_OUT"
  | "SETTLED";

export type JuryEngagementKind = "BOOKMARK" | "HELPFUL" | "FOLLOW";

export type JuryFeedTab = "assigned" | "voted" | "community" | "resolved";

export interface JuryBlurredRegion {
  x: number; // percentage 0..100
  y: number; // percentage 0..100
  w: number; // percentage 0..100
  h: number; // percentage 0..100
  kind: "FACE" | "PHONE" | "ADDRESS" | "ID_CARD" | "NAME" | string;
}

export interface JuryEvidenceRedactionMeta {
  piiMaskedCount: number;
  categories: string[];
  blurredRegions: JuryBlurredRegion[];
  watermark: string;
}

export interface JurorProfileDTO {
  accountId?: string;
  jurorAccountId?: string;
  walletAddress?: string | null;
  eligible: boolean;
  eligibilityReasons: string[];
  kycStatus: IdentityVerification["status"] | string;
  completedDealsCount: number;
  tradingRestricted: boolean;
  isReady: boolean;
  availableStakeMinor: string;
  lockedStakeMinor: string;
  totalEarnedMinor: string;
  totalSlashedMinor: string;
  reputationScore: number;
  casesVoted: number;
  casesMajority: number;
  casesMissed: number;
  fixedStakeMinor: string;
  estimatedBaseRewardMinor: string;
}

export interface JuryVotePreflightDTO {
  ok: boolean;
  errorCode?: string | null;
  message?: string | null;
  walletAddress: string | null;
  linkedWallets?: string[];
  exists: boolean;
  hasTrustline: boolean;
  trustlineAuthorized: boolean;
  usdcBalanceMinor?: string;
  usdcSpendableMinor: string;
  xlmBalanceStroops?: string;
  xlmMinReserveStroops?: string;
  xlmSpendableStroops: string;
  stakeMinor: string;
  fixedStakeMinor?: string;
  requiredStakeMinor?: string;
  estimatedFeeStroops?: string;
  changeTrustReserveStroops?: string;
  requiredXlmStroops?: string;
  usdcIssuer?: string | null;
  contractId?: string | null;
  wrongIssuerUsdcCount?: number;
}

export interface JuryVotePrepareResult {
  hash: string;
  xdr: string;
  expires?: number;
  feeStroops?: string;
  stakeMinor?: string;
}

export interface JuryVoteSubmitResult {
  ok?: boolean;
  hash?: string;
  status?: IntentStatus | string;
  voteTxHash?: string;
  stakeTxHash?: string;
  stakeMinor?: string;
  claimStatus?: JuryClaimStatus;
  committedAt?: number;
  commitmentHash?: string;
  caseStatus?: JuryCaseStatus | string;
  autoTallied?: boolean;
  errorCode?: string;
}

export interface JuryClaimPrepareResult {
  hash: string;
  xdr: string;
  expires?: number;
  feeStroops?: string;
  claimableMinor?: string;
}

export interface JuryClaimSubmitResult {
  ok?: boolean;
  hash?: string;
  status?: IntentStatus | string;
  claimTxHash?: string;
  claimStatus?: JuryClaimStatus;
  claimedMinor?: string;
  claimedAt?: number;
  errorCode?: string;
}

export interface JuryInvitationDTO {
  assignmentId: string;
  caseId: string;
  dealId: string;
  category: string;
  redactedTitle: string;
  redactedSummary: string;
  amountBand: string;
  buyerAlias: string;
  sellerAlias: string;
  fixedStakeMinor: string;
  estimatedFeeRewardMinor: string;
  invitedAt: number;
  inviteExpiresAt: number;
  votingDeadline?: number;
  round: number;
}

export interface JuryFeedPostDTO {
  id: string;
  caseId: string;
  dealId?: string;
  status: JuryCaseStatus;
  category: string;
  redactedTitle: string;
  redactedSummary: string;
  amountBand: string;
  buyerAlias: string;
  sellerAlias: string;
  redactionMeta?: JuryEvidenceRedactionMeta;
  createdAt: number;
  resolvedAt?: number | null;
  bookmarkCount: number;
  helpfulCount: number;
  followCount?: number;
  myEngagements: JuryEngagementKind[];
  hasVoted?: boolean;
  // Assigned / voted fields
  myAssignmentStatus?: JuryAssignmentStatus;
  inviteExpiresAt?: number | null;
  votingDeadline?: number | null;
  fixedStakeMinor?: string;
  estimatedFeeRewardMinor?: string;
  // Resolved case study fields (only when status === "Resolved")
  winnerSide?: JurySide | null;
  buyerVotes?: number | null;
  sellerVotes?: number | null;
  outcomeLabel?: string | null;
}

export interface JuryCourtroomEvidenceDTO {
  id: string;
  name: string;
  type: string;
  hash: string;
  submittedByRole: JurySide | "PARTY";
  at: number;
  redactionMeta: JuryEvidenceRedactionMeta;
}

export interface JuryCourtroomDTO {
  accountId?: string;
  jurorAccountId?: string;
  caseId: string;
  dealId: string;
  status: JuryCaseStatus;
  category: string;
  redactedTitle: string;
  redactedSummary: string;
  redactedTerms: {
    title: string;
    amountBand: string;
    quantity: number;
    condition: string;
    commitments: string;
    returnTerms: string;
  };
  buyerAlias: string;
  sellerAlias: string;
  evidence: JuryCourtroomEvidenceDTO[];
  watermarkText: string;
  votingDeadline: number;
  myAssignmentStatus: JuryAssignmentStatus;
  myStakeLockedMinor: string;
  stakeMinor?: string;
  stakeTxHash?: string | null;
  claimStatus?: JuryClaimStatus;
  claimableMinor?: string;
  claimTxHash?: string | null;
  voteWalletAddress?: string | null;
  estimatedBaseRewardMinor: string;
  myCommit: {
    committedAt: number;
    commitmentHash: string;
  } | null;
  revealedOutcome?: {
    winnerSide: JurySide;
    buyerVotes: number;
    sellerVotes: number;
    myChoice?: JurySide | null;
    myRewardMinor?: string;
    mySlashedMinor?: string;
    settlementAction?: string | null;
    resolvedAt: number;
  } | null;
}

export interface JuryCaseStatusDTO {
  caseId: string;
  dealId: string;
  status: JuryCaseStatus;
  category: string;
  redactedTitle: string;
  redactedSummary: string;
  requiredJurors: number | null;
  selectedCount: number | null;
  committedCount: number | null;
  selectionRound: number;
  reassignCount: number;
  inviteDeadline: number;
  votingDeadline: number;
  createdAt: number;
  resolvedAt?: number | null;
  winnerSide?: JurySide | null;
  buyerVotes?: number | null;
  sellerVotes?: number | null;
  settlementAction?: "RELEASE_TO_SELLER" | "PENDING_RETURN" | "REFUND_TO_BUYER" | null;
  settlementStatus?: "PENDING" | "APPLIED" | "PENDING_ONCHAIN_EXECUTION" | null;
}

export interface JuryHistoryItemDTO {
  assignmentId: string;
  caseId: string;
  category: string;
  redactedTitle: string;
  amountBand: string;
  status: JuryAssignmentStatus;
  myChoice?: JurySide | null;
  winnerSide?: JurySide | null;
  voteSplit?: string | null;
  isUnanimous?: boolean;
  baseRewardMinor: string;
  slashingBonusMinor: string;
  totalEarnedMinor: string;
  slashedMinor: string;
  stakeMinor?: string;
  stakeTxHash?: string | null;
  claimStatus?: JuryClaimStatus;
  claimableMinor?: string;
  claimTxHash?: string | null;
  voteWalletAddress?: string | null;
  claimedAt?: number | null;
  reputationDelta: number;
  resolvedAt?: number | null;
  settledAt?: number | null;
}

export interface CreateJuryCaseInput {
  dealId: string;
  reason: string;
  summary: string;
  category?: string;
  evidenceIds?: string[];
  requestId: string;
}
