import React from "react";
import {
  formatAssetFromBaseUnits,
  formatVndInteger,
} from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface VndAmountProps {
  amount: number | string | bigint;
  usdcBaseUnits?: string | bigint | null;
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
  usdcBaseUnits,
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
        {formatVndInteger(amount, { compact })}
      </span>
      {usdcBaseUnits !== undefined && usdcBaseUnits !== null && (
        <span className="font-mono-tabular text-xs font-medium text-vpay-muted">
          {formatAssetFromBaseUnits(usdcBaseUnits, "USDC", { showUnit: true })}
        </span>
      )}
    </div>
  );
}
