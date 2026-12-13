"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileSearch,
  FolderLock,
  Gavel,
  Info,
  Lock,
  MessageSquareReply,
  PackageCheck,
  RotateCcw,
  Scale,
  SendToBack,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  getDealAsset,
  getDealPrincipalMinor,
} from "@/components/features/transactions/transaction-helpers";
import {
  extractDecisionSummary,
  extractDisputeNotes,
  getNextStepGuidance,
  isDisputePhase,
} from "@/components/features/returns/dispute-flow-helpers";
import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { cn } from "@/lib/utils";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import type { LiveOrder } from "@/types/vpay";

interface DisputeSubNavProps {
  order: LiveOrder;
  currentScreenLabel: string;
}

interface StepItem {
  key: string;
  stepNumber: number;
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
  locked: boolean;
  lockReason?: string;
  completed?: boolean;
}

export function DisputeSubNav({
  order,
  currentScreenLabel,
}: DisputeSubNavProps) {
  const pathname = usePathname();
  const { user } = useAccount();
  const id = order.id;

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeStepRef = useRef<HTMLAnchorElement | HTMLButtonElement | null>(
    null
  );
  const [lockedNotice, setLockedNotice] = useState<{
    label: string;
    reason: string;
  } | null>(null);
  const [nowUnix, setNowUnix] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowUnix(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setLockedNotice(null);
    if (activeStepRef.current) {
      activeStepRef.current.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      });
    }
  }, [pathname]);

  const wallet = walletForDeal(user, order);
  const isBuyer = Boolean(wallet && order.buyer === wallet);
  const isSeller = Boolean(wallet && order.seller === wallet);
  const returnShipment = order.shipments.find((s) => s.leg === "return");
  const decision = useMemo(() => extractDecisionSummary(order), [order]);
  const notes = useMemo(() => extractDisputeNotes(order), [order]);
  const guidance = useMemo(
    () => getNextStepGuidance(order, wallet),
    [order, wallet]
  );

  const navItems = useMemo<StepItem[]>(() => {
    const activeDispute = isDisputePhase(order.phase);
    const hasReturnContext =
      decision.needsReturn ||
      ["ReturnRequired", "ReturnInspect", "ReturnDisputed"].includes(
        order.phase
      ) ||
      Boolean(returnShipment) ||
      Boolean(order.returnDelivery);

    const respondLocked = !activeDispute && notes.length === 0;
    const decisionLocked =
      !decision.hasDecision && !decision.draftNote && !activeDispute;

    const submitLocked = isSeller
      ? {
          locked: true,
          reason: "Chỉ Người mua thực hiện khai báo vận đơn hoàn hàng.",
        }
      : order.phase !== "ReturnRequired" && !returnShipment
        ? {
            locked: true,
            reason: `Chỉ mở khi giao dịch ở giai đoạn Chờ trả hàng.`,
          }
        : { locked: false };

    const inspectLocked = isBuyer
      ? {
          locked: true,
          reason: "Chỉ Người bán kiểm tra và xác nhận tình trạng hàng hoàn.",
        }
      : order.phase !== "ReturnInspect"
        ? {
            locked: true,
            reason: "Chỉ mở khi kiện hàng hoàn đã giao tới Người bán để kiểm tra.",
          }
        : { locked: false };

    const secondaryActive = order.phase === "ReturnDisputed";

    return [
      {
        key: "detail",
        stepNumber: 1,
        label: "Hồ sơ chi tiết",
        href: VPAY_ROUTES.APP_DISPUTE_DETAIL(id),
        icon: FileSearch,
        exact: true,
        locked: false,
      },
      {
        key: "evidence",
        stepNumber: 2,
        label: "Bằng chứng",
        href: VPAY_ROUTES.APP_DISPUTE_EVIDENCE(id),
        icon: FolderLock,
        locked: false,
      },
      {
        key: "respond",
        stepNumber: 3,
        label: "Giải trình",
        href: VPAY_ROUTES.APP_DISPUTE_RESPOND(id),
        icon: MessageSquareReply,
        locked: respondLocked,
        lockReason: respondLocked
          ? `Chỉ mở khi giao dịch đang ở trạng thái ${TERMS.DISPUTE.toLowerCase()}.`
          : undefined,
      },
      {
        key: "decision",
        stepNumber: 4,
        label: `Phán quyết`,
        href: VPAY_ROUTES.APP_DISPUTE_DECISION(id),
        icon: Gavel,
        locked: decisionLocked,
        lockReason: decisionLocked
          ? `Chưa có phán quyết từ ${TERMS.ARBITRATOR}.`
          : undefined,
        completed: decision.hasDecision,
      },
      {
        key: "return",
        stepNumber: 5,
        label: "Lộ trình hoàn hàng",
        href: VPAY_ROUTES.APP_DISPUTE_RETURN(id),
        icon: RotateCcw,
        exact: true,
        locked: !hasReturnContext,
        lockReason: !hasReturnContext
          ? "Chỉ mở khi phán quyết yêu cầu hoàn trả hàng."
          : undefined,
      },
      {
        key: "return-submit",
        stepNumber: 6,
        label: "Gửi vận đơn hoàn",
        href: VPAY_ROUTES.APP_DISPUTE_RETURN_SUBMIT(id),
        icon: SendToBack,
        locked: submitLocked.locked,
        lockReason: submitLocked.reason,
        completed: Boolean(returnShipment),
      },
      {
        key: "return-inspect",
        stepNumber: 7,
        label: "Kiểm tra hàng hoàn",
        href: VPAY_ROUTES.APP_DISPUTE_RETURN_INSPECT(id),
        icon: PackageCheck,
        locked: inspectLocked.locked,
        lockReason: inspectLocked.reason,
      },
      {
        key: "secondary",
        stepNumber: 8,
        label: TERMS.RETURN_DISPUTED,
        href: VPAY_ROUTES.APP_DISPUTE_SECONDARY(id),
        icon: Scale,
        locked: !secondaryActive,
        lockReason: !secondaryActive
          ? `Chỉ mở khi phát sinh ${TERMS.RETURN_DISPUTED}.`
          : undefined,
      },
    ];
  }, [
    id,
    order.phase,
    decision.needsReturn,
    decision.hasDecision,
    decision.draftNote,
    returnShipment,
    order.returnDelivery,
    notes.length,
    isSeller,
    isBuyer,
  ]);

  const countdown = useMemo(() => {
    if (!guidance.deadlineUnix || guidance.deadlineUnix <= 0) return null;
    // Reference nowUnix so live tick updates countdown every second
    void nowUnix;
    return getUnixCountdownParts(guidance.deadlineUnix);
  }, [guidance.deadlineUnix, nowUnix]);

  const toneStyle = {
    info: "border-border bg-surface-lowest",
    warning: "border-amber-500/35 bg-amber-50/70",
    emerald: "border-vpay-emerald/35 bg-vpay-emerald/5",
    destructive: "border-vpay-danger/35 bg-vpay-danger-soft/50",
  }[guidance.tone];

  const showGuidanceCta =
    Boolean(guidance.ctaHref && guidance.ctaLabel) &&
    pathname !== guidance.ctaHref;

  return (
    <div className="space-y-3">
      {/* Breadcrumb & Case Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav
          aria-label="Đường dẫn điều hướng"
          className="flex flex-wrap items-center gap-1.5 text-xs text-vpay-muted"
        >
          <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
            Tổng quan
          </Link>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          <Link href={VPAY_ROUTES.APP_DISPUTES} className="hover:text-vpay-ink">
            {TERMS.DISPUTE}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          <Link
            href={VPAY_ROUTES.APP_DISPUTE_DETAIL(id)}
            className="font-mono-tabular font-semibold text-vpay-ink hover:underline"
          >
            {truncateMiddle(order.id, 6, 4)}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="font-medium text-vpay-ink" aria-current="location">
            {currentScreenLabel}
          </span>
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={VPAY_ROUTES.APP_TX_DETAIL(id)}
            className="inline-flex min-h-9 items-center gap-1 text-xs font-medium text-vpay-emerald hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Xem {TERMS.DEAL.toLowerCase()} gốc
          </Link>
          <Badge variant="outline" className="font-mono-tabular">
            {formatAssetFromBaseUnits(
              getDealPrincipalMinor(order),
              getDealAsset(order),
              { showUnit: true }
            )}
          </Badge>
          <StatusBadge status={order.phase} />
        </div>
      </div>

      {/* Phase-Aware & Role-Aware Stepper Navigation */}
      <nav
        aria-label={`Các bước xử lý ${TERMS.DISPUTE.toLowerCase()}`}
        className="space-y-2"
      >
        <div
          ref={scrollContainerRef}
          className="overflow-x-auto rounded-xl border border-border bg-surface-lowest p-1.5 shadow-card"
        >
          <ol className="flex min-w-max items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = item.exact
                ? pathname === item.href
                : pathname === item.href || pathname?.startsWith(`${item.href}/`);

              if (item.locked && !active) {
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      aria-disabled="true"
                      title={item.lockReason}
                      onClick={() =>
                        setLockedNotice({
                          label: item.label,
                          reason:
                            item.lockReason ??
                            "Bước này chưa mở ở giai đoạn hiện tại.",
                        })
                      }
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-vpay-muted/65 transition-colors hover:bg-surface-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        {item.stepNumber}. {item.label}
                      </span>
                    </button>
                  </li>
                );
              }

              return (
                <li key={item.key}>
                  <Link
                    ref={
                      active
                        ? (el) => {
                            activeStepRef.current = el;
                          }
                        : undefined
                    }
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-primary text-vpay-lime shadow-sm"
                        : item.completed
                          ? "bg-vpay-emerald/10 text-vpay-emerald-deep hover:bg-vpay-emerald/15"
                          : "text-vpay-ink hover:bg-surface-low"
                    )}
                  >
                    {item.completed && !active ? (
                      <CheckCircle2
                        className="h-3.5 w-3.5 shrink-0 text-vpay-emerald"
                        aria-hidden="true"
                      />
                    ) : (
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {item.stepNumber}. {item.label}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>

        {lockedNotice && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-low px-3 py-2 text-xs text-vpay-ink"
          >
            <span className="inline-flex items-center gap-1.5">
              <Info className="h-3.5 w-3.5 shrink-0 text-vpay-muted" />
              <span>
                Mục <strong>{lockedNotice.label}</strong> đang khóa:{" "}
                {lockedNotice.reason}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setLockedNotice(null)}
              className="min-h-9 rounded px-2 text-xs font-semibold text-vpay-muted hover:text-vpay-ink"
            >
              Ẩn
            </button>
          </div>
        )}
      </nav>

      {/* "Bước tiếp theo của bạn" Card with Deadline on Every Dispute Screen */}
      <section
        aria-label="Bước tiếp theo của bạn"
        className={cn(
          "rounded-xl border p-4 shadow-card transition-colors",
          toneStyle
        )}
      >
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="text-[11px]">
                Bước tiếp theo của bạn
              </Badge>
              <span className="text-xs font-medium text-vpay-muted">
                Giai đoạn: <strong className="text-vpay-ink">{guidance.phaseText}</strong>
              </span>
              <span className="text-xs text-vpay-muted">
                • Người quyết định:{" "}
                <strong className="text-vpay-ink">{guidance.deciderLabel}</strong>
              </span>
            </div>

            <div className="text-sm font-bold text-vpay-ink">
              {guidance.actionTitle}
            </div>
            <p className="max-w-3xl text-xs leading-relaxed text-vpay-muted">
              {guidance.actionDescription}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 lg:shrink-0">
            {countdown && (
              <div className="rounded-lg border border-border bg-surface-lowest px-3 py-2 text-xs">
                <div className="flex items-center gap-1 text-[11px] font-semibold text-vpay-muted">
                  <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                  Thời hạn xử lý
                </div>
                <div className="mt-0.5 font-mono-tabular font-bold text-vpay-ink">
                  {countdown.expired ? "Đã đến hạn" : `Còn ${countdown.label}`}
                </div>
                <div className="text-[11px] text-vpay-muted">
                  {formatUnixTimestampVi(guidance.deadlineUnix)}
                </div>
              </div>
            )}

            {showGuidanceCta && guidance.ctaHref && (
              <Button size="sm" variant="accent" className="min-h-9" asChild>
                <Link href={guidance.ctaHref}>
                  {guidance.ctaLabel}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </Button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
