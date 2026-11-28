import React from "react";
import { CheckCircle2, Clock, AlertTriangle, Circle } from "lucide-react";
import { formatDateTimeVi, formatUnixTimestampVi } from "@/lib/formatters";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import type { TimelineEvent } from "@/types/vpay";
import { cn } from "@/lib/utils";

const ACTOR_LABELS: Record<TimelineEvent["actor"], string> = {
  BUYER: "Người mua",
  SELLER: "Người bán",
  SYSTEM: "Hệ thống VPay",
  ARBITRATOR: "Trọng tài viên",
  STELLAR_CONTRACT: "Soroban Contract",
};

interface TimelineProps {
  events: TimelineEvent[];
  className?: string;
}

function formatEventTime(ts: string): string {
  if (/^\d{9,11}$/.test(ts)) {
    return formatUnixTimestampVi(Number(ts));
  }
  return formatDateTimeVi(ts);
}

export function Timeline({ events, className }: TimelineProps) {
  return (
    <ol className={cn("relative space-y-5 border-l border-border pl-6", className)}>
      {events.map((event) => {
        const status = event.status ?? "completed";
        const Icon =
          status === "completed"
            ? CheckCircle2
            : status === "danger"
              ? AlertTriangle
              : status === "active"
                ? Clock
                : Circle;

        const iconStyle =
          status === "completed"
            ? "bg-vpay-emerald/15 text-vpay-emerald border-vpay-emerald/30"
            : status === "danger"
              ? "bg-vpay-danger-soft text-vpay-danger border-vpay-danger/30"
              : status === "active"
                ? "bg-vpay-lime text-vpay-lime-ink border-vpay-lime-ink/20"
                : "bg-surface-container text-vpay-muted border-border";

        return (
          <li key={event.id} className="relative">
            <span
              className={cn(
                "absolute -left-[35px] top-0.5 flex h-6 w-6 items-center justify-center rounded-full border",
                iconStyle
              )}
            >
              <Icon className="h-3.5 w-3.5" />
            </span>

            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-vpay-ink">
                  {event.title}
                </h4>
                <span className="font-mono-tabular text-xs text-vpay-muted">
                  {formatEventTime(event.timestamp)}
                </span>
              </div>

              <p className="text-xs leading-relaxed text-vpay-muted">
                {event.description}
              </p>

              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded bg-surface-low px-2 py-0.5 text-[11px] font-medium text-vpay-muted">
                  {ACTOR_LABELS[event.actor]}
                </span>
                {event.stellarTxHash && (
                  <StellarTxBadge
                    hash={event.stellarTxHash}
                    label="On-chain"
                    className="py-0.5 text-[11px]"
                  />
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
