"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  GitBranch,
  ShieldCheck,
  ArrowRight,
  Lock,
  Scale,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  EscrowLifecycleBranch,
  EscrowLifecycleStep,
  EscrowPhase,
  EscrowStatus,
} from "@/types/vpay";
import { cn } from "@/lib/utils";

export const LIVE_LIFECYCLE_NORMAL_STEPS: EscrowLifecycleStep[] = [
  {
    stepNumber: 1,
    id: "step-1-create",
    title: "Khởi tạo thỏa thuận ký quỹ",
    subtitle: "Người bán thiết lập điều khoản, giá trị ký quỹ và thời hạn hậu kiểm",
    actorLabel: "Người bán",
    escrowStatuses: ["AwaitingBuyer", "DRAFT", "PENDING_BUYER_JOIN"],
    stellarMethod: "create_escrow",
  },
  {
    stepNumber: 2,
    id: "step-2-accept",
    title: "Người mua chấp nhận & Giữ chỗ",
    subtitle: "Đối chiếu hash điều khoản, chấp nhận và giữ chỗ trong hạn",
    actorLabel: "Người mua",
    escrowStatuses: ["Reserved", "PENDING_BUYER_JOIN"],
  },
  {
    stepNumber: 3,
    id: "step-3-prepare",
    title: "Chuẩn bị lệnh Soroban & Ký nạp",
    subtitle: "Backend tạo XDR; người mua ký nạp USDC / XLM bằng ví Varial",
    actorLabel: "Người mua & Varial",
    escrowStatuses: ["Processing", "AWAITING_PAYMENT"],
    stellarMethod: "fund_escrow",
  },
  {
    stepNumber: 4,
    id: "step-4-funded",
    title: "Tài sản đã khóa trên hợp đồng Soroban",
    subtitle: "Sổ cái Stellar Testnet xác nhận số dư ký quỹ hợp lệ",
    actorLabel: "Soroban Contract",
    escrowStatuses: ["Funded", "ESCROW_LOCKED"],
    stellarMethod: "fund_escrow",
  },
  {
    stepNumber: 5,
    id: "step-5-handover",
    title: "Người bán khai vận đơn gửi đi",
    subtitle: "Khai báo mã vận đơn giao đi trong hạn ship_window",
    actorLabel: "Người bán",
    escrowStatuses: ["Funded", "Shipped", "SHIPPING"],
    stellarMethod: "mark_shipped",
  },
  {
    stepNumber: 6,
    id: "step-6-transit",
    title: "Đang vận chuyển & Đối soát hãng",
    subtitle: "Webhook vận chuyển đồng bộ trạng thái Accepted -> InTransit",
    actorLabel: "Đơn vị vận chuyển",
    escrowStatuses: ["Shipped", "SHIPPING"],
  },
  {
    stepNumber: 7,
    id: "step-7-delivered",
    title: "Xác nhận đã giao & Mở hậu kiểm",
    subtitle: "Mốc Delivered kích hoạt đồng hồ đếm ngược hậu kiểm",
    actorLabel: "Worker & Soroban",
    escrowStatuses: ["Inspecting", "INSPECTION_72H"],
  },
  {
    stepNumber: 8,
    id: "step-8-inspection",
    title: "Người mua hậu kiểm hàng hóa",
    subtitle: "Kiểm tra sản phẩm và xác nhận sớm hoặc mở khiếu nại trong hạn",
    actorLabel: "Người mua",
    escrowStatuses: ["Inspecting", "INSPECTION_72H"],
  },
  {
    stepNumber: 9,
    id: "step-9-release",
    title: "Quyết toán on-chain",
    subtitle: "Người mua ký release hoặc worker tất toán khi hết hạn hậu kiểm",
    actorLabel: "Soroban Contract",
    escrowStatuses: ["Released", "COMPLETED"],
    stellarMethod: "confirm_delivery",
  },
  {
    stepNumber: 10,
    id: "step-10-receipt",
    title: "Lưu biên nhận & Lịch sử sổ cái",
    subtitle: "Đối chiếu hash giao dịch và ledger receipt trên Stellar Explorer",
    actorLabel: "Hệ thống VPay",
    escrowStatuses: ["Released", "Refunded", "Split", "COMPLETED"],
  },
];

export const LIVE_LIFECYCLE_BRANCHES: EscrowLifecycleBranch[] = [
  {
    id: "br-01",
    code: "N1",
    group: "CANCEL_EXPIRE",
    groupLabel: "Hủy & Hết hạn",
    fromStepNumber: 2,
    title: "Hủy / Rời giao dịch trước ký quỹ",
    triggerCondition: "Người bán hủy hoặc người mua rời khi ở AwaitingBuyer / Reserved",
    outcome: "Giao dịch chuyển Cancelled hoặc quay về AwaitingBuyer.",
    severity: "info",
  },
  {
    id: "br-02",
    code: "N2",
    group: "CANCEL_EXPIRE",
    groupLabel: "Hủy & Hết hạn",
    fromStepNumber: 3,
    title: "Hết hạn giữ chỗ hoặc lỗi nạp",
    triggerCondition: "Quá reserved_until mà chưa xác nhận escrow trên Stellar",
    outcome: "Worker đối soát exists(id) và mở lại AwaitingBuyer.",
    severity: "warning",
  },
  {
    id: "br-03",
    code: "N3",
    group: "CANCEL_EXPIRE",
    groupLabel: "Hủy & Hết hạn",
    fromStepNumber: 4,
    title: "Yêu cầu hủy trước khi bàn giao (CancelPending)",
    triggerCondition: "Người mua ký request_cancel khi đang ở Funded; hoặc NoHandover",
    outcome: "Nếu chưa bàn giao, contract hoàn 100% tiền ký quỹ về người mua (Refunded).",
    severity: "warning",
  },
  {
    id: "br-04",
    code: "N4",
    group: "DISPUTE_NEGOTIATION",
    groupLabel: "Khiếu nại & Hòa giải",
    fromStepNumber: 8,
    title: "Mở khiếu nại on-chain (Disputed)",
    triggerCondition: "Bên mua/bán ký dispute trước deadline hoặc hãng báo Lost/Conflict",
    outcome: "Khóa giải ngân trên contract và mở luồng bổ sung chứng cứ.",
    severity: "danger",
  },
  {
    id: "br-05",
    code: "N5",
    group: "DISPUTE_NEGOTIATION",
    groupLabel: "Khiếu nại & Hòa giải",
    fromStepNumber: 8,
    title: "Nộp chứng cứ SHA-256",
    triggerCondition: "Tải ảnh, PDF hoặc WebM (≤5 MiB) lên hồ sơ giao dịch",
    outcome: "Lưu tệp kèm mã băm SHA-256 bất biến cho phân xử.",
    severity: "info",
  },
  {
    id: "br-06",
    code: "N6",
    group: "DISPUTE_NEGOTIATION",
    groupLabel: "Khiếu nại & Hòa giải",
    fromStepNumber: 8,
    title: "Giải trình & Yêu cầu bổ sung",
    triggerCondition: "Hai bên gửi Response hoặc người phân xử gửi EvidenceRequest",
    outcome: "Ghi nhận mốc thời gian phản hồi trong lịch sử hồ sơ.",
    severity: "emerald",
  },
  {
    id: "br-07",
    code: "N7",
    group: "DISPUTE_NEGOTIATION",
    groupLabel: "Khiếu nại & Hòa giải",
    fromStepNumber: 8,
    title: "Phân công Trọng tài viên (Admin)",
    triggerCondition: "Admin ký lệnh assign cho tài khoản resolver hợp lệ",
    outcome: "Trọng tài tiếp nhận hoặc từ chối phân công qua ghi chú hồ sơ.",
    severity: "info",
  },
  {
    id: "br-08",
    code: "N8",
    group: "ARBITRATION_VERDICT",
    groupLabel: "Trọng tài & Phán quyết",
    fromStepNumber: 9,
    title: "Dự thảo kết luận (DraftDecision)",
    triggerCondition: "Trọng tài ghi nhận dự thảo phương án xử lý trước khi ký",
    outcome: "Lưu vết chuẩn bị quyết toán trong nhật ký nghiệp vụ.",
    severity: "warning",
  },
  {
    id: "br-09",
    code: "N9",
    group: "ARBITRATION_VERDICT",
    groupLabel: "Trọng tài & Phán quyết",
    fromStepNumber: 9,
    title: "Phán quyết: Giải ngân 100% Người bán",
    triggerCondition: "Trọng tài ký decide với buyerShare = 0 và needsReturn = false",
    outcome: "Contract chuyển toàn bộ khoản ký quỹ cho người bán (Released).",
    severity: "emerald",
  },
  {
    id: "br-10",
    code: "N10",
    group: "ARBITRATION_VERDICT",
    groupLabel: "Trọng tài & Phán quyết",
    fromStepNumber: 9,
    title: "Phán quyết: Chia tỷ lệ (Split)",
    triggerCondition: "Trọng tài ký decide với buyerShare > 0 và < tổng ký quỹ",
    outcome: "Contract phân bổ tài sản ký quỹ đồng thời cho cả hai bên (Split).",
    severity: "info",
  },
  {
    id: "br-11",
    code: "N11",
    group: "ARBITRATION_VERDICT",
    groupLabel: "Trọng tài & Phán quyết",
    fromStepNumber: 9,
    title: "Phán quyết: Hoàn 100% Người mua",
    triggerCondition: "Trọng tài ký decide với buyerShare = tổng, needsReturn = false",
    outcome: "Contract hoàn toàn bộ khoản ký quỹ cho người mua (Refunded).",
    severity: "danger",
  },
  {
    id: "br-12",
    code: "N12",
    group: "RETURN_SECONDARY",
    groupLabel: "Hoàn hàng & Thứ cấp",
    fromStepNumber: 9,
    title: "Yêu cầu trả hàng trước khi quyết toán (ReturnRequired)",
    triggerCondition: "Trọng tài ký decide với needsReturn = true và buyerShare > 0",
    outcome: "Tiền giữ trên contract cho tới khi hoàn tất vận chuyển ngược.",
    severity: "warning",
  },
  {
    id: "br-13",
    code: "N13",
    group: "RETURN_SECONDARY",
    groupLabel: "Hoàn hàng & Thứ cấp",
    fromStepNumber: 9,
    title: "Gửi hàng hoàn & Kiểm tra hàng hoàn (ReturnInspect)",
    triggerCondition: "Người mua khai vận đơn return; người bán kiểm tra khi Delivered",
    outcome: "Người bán ký release hoặc hết hạn tự động giải ngân theo phán quyết.",
    severity: "emerald",
  },
  {
    id: "br-14",
    code: "N14",
    group: "RETURN_SECONDARY",
    groupLabel: "Hoàn hàng & Thứ cấp",
    fromStepNumber: 9,
    title: "Tranh chấp hàng hoàn (ReturnDisputed)",
    triggerCondition: "Người bán khiếu nại hàng hoàn hoặc quá hạn return_window",
    outcome: "Trọng tài ký decide lần cuối để phân bổ khoản ký quỹ trên Soroban.",
    severity: "danger",
  },
];

export interface SharedTransactionTimelineProps {
  currentStatus?: EscrowPhase | EscrowStatus | string;
  activeBranchIds?: string[];
  txCode?: string;
  stellarContractId?: string;
  defaultView?: "all" | "normal" | "branches";
  compact?: boolean;
  onSelectBranch?: (branch: EscrowLifecycleBranch) => void;
  className?: string;
}

const STATUS_TO_STEP_INDEX: Record<string, number> = {
  // 15 live phases
  AwaitingBuyer: 1,
  Reserved: 2,
  Processing: 3,
  Funded: 4,
  CancelPending: 4,
  Shipped: 6,
  Inspecting: 8,
  Disputed: 8,
  ReturnRequired: 9,
  ReturnInspect: 9,
  ReturnDisputed: 9,
  Released: 10,
  Refunded: 10,
  Split: 10,
  Cancelled: 2,
  // Legacy statuses
  DRAFT: 1,
  PENDING_BUYER_JOIN: 2,
  AWAITING_PAYMENT: 3,
  ESCROW_LOCKED: 4,
  SHIPPING: 6,
  INSPECTION_72H: 8,
  DISPUTED: 8,
  ARBITRATION_REVIEW: 9,
  COMPLETED: 10,
  REFUNDED: 10,
  CANCELLED: 2,
};

const GROUP_META: Record<
  EscrowLifecycleBranch["group"],
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  CANCEL_EXPIRE: { label: "Hủy & Hết hạn (3)", icon: XCircle },
  DISPUTE_NEGOTIATION: {
    label: "Khiếu nại & Hòa giải (4)",
    icon: AlertTriangle,
  },
  ARBITRATION_VERDICT: { label: "Trọng tài & Phán quyết (4)", icon: Scale },
  RETURN_SECONDARY: {
    label: "Hoàn hàng & Thứ cấp (3)",
    icon: RotateCcw,
  },
};

export function SharedTransactionTimeline({
  currentStatus = "Inspecting",
  activeBranchIds = [],
  txCode,
  stellarContractId,
  defaultView = "all",
  compact = false,
  onSelectBranch,
  className,
}: SharedTransactionTimelineProps) {
  const [viewMode, setViewMode] = useState<"all" | "normal" | "branches">(
    defaultView
  );
  const [selectedGroup, setSelectedGroup] = useState<
    "ALL" | EscrowLifecycleBranch["group"]
  >("ALL");

  const activeStepNumber = STATUS_TO_STEP_INDEX[currentStatus] ?? 4;

  const defaultBranchIds = useMemo(() => {
    if (activeBranchIds.length > 0) return activeBranchIds;
    if (currentStatus === "CancelPending") return ["br-03"];
    if (currentStatus === "Disputed" || currentStatus === "DISPUTED")
      return ["br-04", "br-05"];
    if (currentStatus === "ReturnRequired") return ["br-12"];
    if (currentStatus === "ReturnInspect") return ["br-13"];
    if (
      currentStatus === "ReturnDisputed" ||
      currentStatus === "ARBITRATION_REVIEW"
    ) {
      return ["br-14"];
    }
    if (currentStatus === "Split") return ["br-10"];
    if (currentStatus === "Refunded" || currentStatus === "REFUNDED")
      return ["br-03", "br-11"];
    if (currentStatus === "Cancelled" || currentStatus === "CANCELLED")
      return ["br-01"];
    return [];
  }, [activeBranchIds, currentStatus]);

  const filteredBranches = useMemo(() => {
    if (selectedGroup === "ALL") return LIVE_LIFECYCLE_BRANCHES;
    return LIVE_LIFECYCLE_BRANCHES.filter((b) => b.group === selectedGroup);
  }, [selectedGroup]);

  const isTerminalSuccess =
    currentStatus === "Released" ||
    currentStatus === "Split" ||
    currentStatus === "COMPLETED";
  const isCancelled =
    currentStatus === "Cancelled" || currentStatus === "CANCELLED";
  const isDisputeState = [
    "Disputed",
    "ReturnDisputed",
    "DISPUTED",
    "ARBITRATION_REVIEW",
    "CANCELLED",
    "Cancelled",
  ].includes(currentStatus);

  return (
    <section
      className={cn(
        "rounded-xl border border-border bg-surface-lowest p-4 shadow-card sm:p-6",
        className
      )}
    >
      <div className="flex flex-col justify-between gap-4 border-b border-border pb-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="emerald" className="gap-1">
              <ShieldCheck className="h-3.5 w-3.5" />
              Vòng đời ký quỹ Soroban
            </Badge>
            <Badge variant="outline" className="font-mono-tabular">
              10 bước chuẩn • 14 nhánh xử lý
            </Badge>
            {txCode && (
              <Badge variant="secondary" className="font-mono-tabular">
                {txCode}
              </Badge>
            )}
          </div>
          <h2 className="mt-2 text-lg font-bold tracking-tight text-vpay-ink">
            Bản đồ trạng thái giao dịch & xử lý ngoại lệ
          </h2>
          <p className="mt-0.5 text-xs text-vpay-muted">
            Tài sản ký quỹ (Circle USDC / XLM Testnet) được khóa trên hợp đồng Soroban ở mọi điểm chuyển tiếp
            cho đến khi giải ngân, hoàn tiền hoặc phân chia.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1 rounded-lg border border-border bg-surface-low p-1">
          {(
            [
              { id: "all", label: "Toàn bộ" },
              { id: "normal", label: "10 bước chuẩn" },
              { id: "branches", label: "14 nhánh xử lý" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setViewMode(tab.id)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                viewMode === tab.id
                  ? "bg-primary text-white shadow-sm"
                  : "text-vpay-muted hover:text-vpay-ink"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {(viewMode === "all" || viewMode === "normal") && (
        <div className="mt-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-vpay-muted">
              <Lock className="h-3.5 w-3.5 text-vpay-emerald" />
              Luồng ký quỹ tiêu chuẩn (10 bước)
            </h3>
            {stellarContractId && (
              <span className="hidden font-mono-tabular text-[11px] text-vpay-muted sm:inline">
                Contract: {stellarContractId.slice(0, 8)}...
                {stellarContractId.slice(-6)}
              </span>
            )}
          </div>

          <ol
            className={cn(
              "grid gap-3",
              compact
                ? "grid-cols-1 md:grid-cols-2"
                : "grid-cols-1 md:grid-cols-2 xl:grid-cols-5"
            )}
          >
            {LIVE_LIFECYCLE_NORMAL_STEPS.map((step) => {
              const isCompleted = isTerminalSuccess
                ? true
                : step.stepNumber < activeStepNumber && !isCancelled;
              const isCurrent =
                !isTerminalSuccess && step.stepNumber === activeStepNumber;
              const isInterrupted = isCurrent && isDisputeState;

              return (
                <li
                  key={step.id}
                  className={cn(
                    "relative flex flex-col justify-between rounded-lg border p-3.5 transition-all",
                    isCompleted &&
                      "border-vpay-emerald/25 bg-vpay-emerald/[0.04]",
                    isCurrent &&
                      !isInterrupted &&
                      "border-vpay-charcoal bg-surface-low ring-2 ring-vpay-lime/70",
                    isInterrupted &&
                      "border-vpay-danger/40 bg-vpay-danger-soft/35",
                    !isCompleted &&
                      !isCurrent &&
                      "border-border bg-surface-lowest opacity-80"
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          "inline-flex h-6 w-6 items-center justify-center rounded-full font-mono-tabular text-xs font-bold",
                          isCompleted && "bg-vpay-emerald text-white",
                          isCurrent &&
                            !isInterrupted &&
                            "bg-primary text-vpay-lime",
                          isInterrupted && "bg-vpay-danger text-white",
                          !isCompleted &&
                            !isCurrent &&
                            "bg-surface-container text-vpay-muted"
                        )}
                      >
                        {step.stepNumber}
                      </span>

                      {isCompleted ? (
                        <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                      ) : isInterrupted ? (
                        <AlertTriangle className="h-4 w-4 text-vpay-danger" />
                      ) : isCurrent ? (
                        <Clock className="h-4 w-4 text-vpay-ink" />
                      ) : null}
                    </div>

                    <h4 className="mt-2.5 text-sm font-semibold leading-snug text-vpay-ink">
                      {step.title}
                    </h4>
                    <p className="mt-1 text-xs leading-relaxed text-vpay-muted">
                      {step.subtitle}
                    </p>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-border/60 pt-2 text-[11px]">
                    <span className="font-medium text-vpay-muted">
                      {step.actorLabel}
                    </span>
                    {step.slaLabel && (
                      <Badge
                        variant="outline"
                        className="px-1.5 py-0 font-mono-tabular text-[10px]"
                      >
                        {step.slaLabel}
                      </Badge>
                    )}
                    {step.stellarMethod && !step.slaLabel && (
                      <span className="font-mono-tabular text-[10px] text-vpay-emerald-deep">
                        {step.stellarMethod}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {(viewMode === "all" || viewMode === "branches") && (
        <div className="mt-6 border-t border-border pt-5">
          <div className="mb-3 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-vpay-muted">
              <GitBranch className="h-3.5 w-3.5 text-vpay-ink" />
              14 nhánh ngoại lệ, khiếu nại, trọng tài & hoàn trả hàng
            </h3>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={selectedGroup === "ALL" ? "default" : "outline"}
                onClick={() => setSelectedGroup("ALL")}
                className="h-7 px-2.5 text-[11px]"
              >
                Tất cả (14)
              </Button>
              {(
                Object.keys(GROUP_META) as Array<EscrowLifecycleBranch["group"]>
              ).map((groupKey) => {
                const meta = GROUP_META[groupKey];
                const Icon = meta.icon;
                return (
                  <Button
                    key={groupKey}
                    type="button"
                    size="sm"
                    variant={selectedGroup === groupKey ? "default" : "outline"}
                    onClick={() => setSelectedGroup(groupKey)}
                    className="h-7 gap-1 px-2.5 text-[11px]"
                  >
                    <Icon className="h-3 w-3" />
                    {meta.label}
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {filteredBranches.map((branch) => {
              const isHighlighted = defaultBranchIds.includes(branch.id);
              const badgeVariant =
                branch.severity === "emerald"
                  ? "emerald"
                  : branch.severity === "danger"
                    ? "destructive"
                    : branch.severity === "warning"
                      ? "warning"
                      : "info";

              return (
                <div
                  key={branch.id}
                  onClick={
                    onSelectBranch ? () => onSelectBranch(branch) : undefined
                  }
                  className={cn(
                    "flex flex-col justify-between rounded-lg border p-3.5 transition-all",
                    onSelectBranch && "cursor-pointer hover:border-primary/40",
                    isHighlighted
                      ? "border-vpay-charcoal bg-surface-low ring-2 ring-vpay-lime/70"
                      : "border-border bg-surface-lowest"
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={badgeVariant}
                          className="font-mono-tabular text-[11px]"
                        >
                          {branch.code}
                        </Badge>
                        <span className="text-[11px] font-medium text-vpay-muted">
                          Từ bước {branch.fromStepNumber}
                        </span>
                      </div>
                      {isHighlighted && (
                        <Badge variant="accent" className="text-[10px]">
                          Đang kích hoạt
                        </Badge>
                      )}
                    </div>

                    <h4 className="mt-2 text-sm font-semibold text-vpay-ink">
                      {branch.title}
                    </h4>
                    <p className="mt-1 text-xs text-vpay-muted">
                      <span className="font-medium text-vpay-ink">
                        Điều kiện:{" "}
                      </span>
                      {branch.triggerCondition}
                    </p>
                  </div>

                  <div className="mt-3 flex items-start gap-1.5 rounded-md bg-surface-low px-2.5 py-2 text-xs text-vpay-ink">
                    <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
                    <span>{branch.outcome}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
