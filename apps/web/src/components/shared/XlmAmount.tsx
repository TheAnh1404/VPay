import React from "react";
import { formatXlmAmount, formatXlmFromStroops } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface XlmAmountProps {
  /** Raw stroops string/bigint OR decimal XLM value when `unit="xlm"`. */
  amount: string | number | bigint;
  unit?: "stroops" | "xlm";
  showNetwork?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<XlmAmountProps["size"]>, string> = {
  sm: "text-sm font-semibold",
  md: "text-base font-semibold",
  lg: "text-xl font-bold",
  xl: "text-2xl font-bold sm:text-3xl",
};

export function XlmAmount({
  amount,
  unit = "stroops",
  showNetwork = false,
  size = "md",
  className,
}: XlmAmountProps) {
  const display =
    unit === "xlm"
      ? formatXlmAmount(typeof amount === "bigint" ? amount.toString() : amount, {
          showUnit: true,
        })
      : formatXlmFromStroops(amount, { showUnit: true });

  return (
    <div className={cn("inline-flex flex-col", className)}>
      <span
        className={cn(
          "font-mono-tabular tracking-tight text-vpay-ink",
          SIZE_CLASSES[size]
        )}
      >
        {display}
      </span>
      {showNetwork && (
        <span className="font-mono-tabular text-[11px] font-medium text-vpay-muted">
          Stellar Testnet • XLM
        </span>
      )}
    </div>
  );
}
