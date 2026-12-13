"use client";

import React from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const BUYER_CHECKOUT_STEPS = [
  {
    id: "terms",
    title: "Xem điều khoản",
    description: "Kiểm tra sản phẩm & cam kết",
  },
  {
    id: "wallet",
    title: "Chọn ví & kiểm tra",
    description: "Liên kết ví & số dư khả dụng",
  },
  {
    id: "fund",
    title: "Ký quỹ",
    description: "Xác nhận khóa tiền an toàn",
  },
] as const;

interface BuyerProgressStepperProps {
  /** 0 = Xem điều khoản, 1 = Chọn ví & kiểm tra, 2 = Ký quỹ, 3 = Hoàn tất cả 3 bước */
  currentStepIndex: 0 | 1 | 2 | 3;
  className?: string;
}

export function BuyerProgressStepper({
  currentStepIndex,
  className,
}: BuyerProgressStepperProps) {
  return (
    <nav
      aria-label="Tiến trình thanh toán người mua"
      className={cn(
        "rounded-xl border border-border bg-surface-lowest p-3 shadow-card sm:p-4",
        className
      )}
    >
      <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
        {BUYER_CHECKOUT_STEPS.map((step, index) => {
          const isCompleted = index < currentStepIndex;
          const isCurrent = index === currentStepIndex;

          return (
            <li
              key={step.id}
              aria-current={isCurrent ? "step" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors motion-reduce:transition-none",
                isCurrent
                  ? "border-primary bg-surface-low/80 ring-1 ring-primary/15"
                  : isCompleted
                    ? "border-vpay-emerald/35 bg-vpay-emerald/5"
                    : "border-border bg-surface-low/40 opacity-80"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono-tabular text-xs font-bold",
                  isCurrent
                    ? "bg-primary text-vpay-lime"
                    : isCompleted
                      ? "bg-vpay-emerald text-white"
                      : "bg-surface-container text-vpay-muted"
                )}
              >
                {isCompleted ? (
                  <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                ) : (
                  index + 1
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={cn(
                      "text-xs font-bold leading-snug",
                      isCurrent
                        ? "text-vpay-ink"
                        : isCompleted
                          ? "text-vpay-emerald-deep"
                          : "text-vpay-muted"
                    )}
                  >
                    {step.title}
                  </span>
                  {isCurrent && (
                    <span className="sr-only"> (Bước hiện tại)</span>
                  )}
                  {isCompleted && (
                    <span className="sr-only"> (Đã hoàn thành)</span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-vpay-muted">
                  {step.description}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
