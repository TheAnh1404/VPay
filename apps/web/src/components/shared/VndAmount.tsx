import React from "react";
import { formatUsdcFromVnd, formatVnd } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface VndAmountProps {
  amount: number;
  showUsdc?: boolean;
  compact?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<VndAmountProps["size"]>, string> = {
  sm: "text-sm font-semibold",
  md: "text-base font-semibold",
  lg: "text-xl font-bold",
  xl: "text-2xl font-bold sm:text-3xl",
};

export function VndAmount({
  amount,
  showUsdc = false,
  compact = false,
  size = "md",
  className,
}: VndAmountProps) {
  return (
    <div className={cn("inline-flex flex-col", className)}>
      <span
        className={cn(
          "font-mono-tabular tracking-tight text-vpay-ink",
          SIZE_CLASSES[size]
        )}
      >
        {formatVnd(amount, { compact })}
      </span>
      {showUsdc && (
        <span className="font-mono-tabular text-xs font-medium text-vpay-muted">
          ≈ {formatUsdcFromVnd(amount)}
        </span>
      )}
    </div>
  );
}
