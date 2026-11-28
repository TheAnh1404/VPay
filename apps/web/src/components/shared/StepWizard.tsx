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

export function StepWizard({
  steps,
  currentStepIndex,
  onStepClick,
  className,
}: StepWizardProps) {
  return (
    <nav aria-label="Tiến trình các bước" className={cn("w-full", className)}>
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {steps.map((step, index) => {
          const isCompleted = index < currentStepIndex;
          const isCurrent = index === currentStepIndex;
          const clickable = Boolean(onStepClick && index <= currentStepIndex);

          return (
            <li key={step.id}>
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && onStepClick?.(index)}
                className={cn(
                  "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-all",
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
                    "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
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
                      "truncate text-xs font-semibold",
                      isCurrent ? "text-vpay-ink" : "text-vpay-muted"
                    )}
                  >
                    {step.title}
                  </div>
                  {step.description && (
                    <div className="mt-0.5 line-clamp-1 text-[11px] text-vpay-muted/85">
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
