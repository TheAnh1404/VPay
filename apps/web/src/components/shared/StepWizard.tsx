import React from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface WizardStep {
  id: string | number;
  title: string;
  description?: string;
}

interface StepWizardProps {
  steps: WizardStep[];
  currentStepIndex: number; // 0-based index
  onStepClick?: (index: number) => void;
  className?: string;
}

const GRID_COLS_BY_COUNT: Record<number, string> = {
  1: "sm:grid-cols-1",
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
  4: "sm:grid-cols-2 lg:grid-cols-4",
  5: "sm:grid-cols-2 lg:grid-cols-5",
};

export function StepWizard({
  steps,
  currentStepIndex,
  onStepClick,
  className,
}: StepWizardProps) {
  const desktopCols =
    GRID_COLS_BY_COUNT[steps.length] ?? "sm:grid-cols-2 lg:grid-cols-4";
  const mobileCompactGrid = steps.length <= 3;

  return (
    <nav aria-label="Tiến trình các bước" className={cn("w-full", className)}>
      <ol
        className={cn(
          "gap-2 sm:grid sm:gap-3",
          mobileCompactGrid
            ? "grid grid-cols-3"
            : "flex overflow-x-auto pb-1 sm:overflow-visible sm:pb-0",
          desktopCols
        )}
      >
        {steps.map((step, index) => {
          const isCompleted = index < currentStepIndex;
          const isCurrent = index === currentStepIndex;
          const clickable = Boolean(onStepClick && index <= currentStepIndex);

          return (
            <li
              key={step.id}
              className={cn(!mobileCompactGrid && "min-w-[140px] shrink-0 sm:min-w-0")}
            >
              <button
                type="button"
                disabled={!clickable}
                aria-current={isCurrent ? "step" : undefined}
                onClick={() => clickable && onStepClick?.(index)}
                className={cn(
                  "flex min-h-11 w-full items-center gap-2 rounded-lg border p-2 text-left transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:items-start sm:gap-3 sm:p-3",
                  isCurrent
                    ? "border-primary bg-surface-lowest shadow-card ring-1 ring-primary/15"
                    : isCompleted
                      ? "border-vpay-emerald/30 bg-vpay-emerald/5 hover:bg-vpay-emerald/10"
                      : "border-border bg-surface-low/60 opacity-75",
                  !clickable && "cursor-default"
                )}
              >
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold sm:mt-0.5",
                    isCurrent
                      ? "bg-primary text-vpay-lime"
                      : isCompleted
                        ? "bg-vpay-emerald text-white"
                        : "bg-surface-container text-vpay-muted"
                  )}
                >
                  {isCompleted ? <Check className="h-3.5 w-3.5" /> : index + 1}
                </span>
                <div className="min-w-0">
                  <div
                    className={cn(
                      "truncate text-[11px] font-semibold sm:text-xs",
                      isCurrent ? "text-vpay-ink" : "text-vpay-muted"
                    )}
                  >
                    {step.title}
                  </div>
                  {step.description && (
                    <div className="mt-0.5 hidden line-clamp-1 text-[11px] text-vpay-muted/85 sm:block">
                      {step.description}
                    </div>
                  )}
                </div>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
