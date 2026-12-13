import React from "react";
import { EscrowAmount } from "@/components/shared/EscrowAmount";

interface XlmAmountProps {
  /** Raw base-unit string/bigint OR decimal value when `unit="xlm"`. */
  amount: string | number | bigint;
  asset?: string;
  unit?: "stroops" | "xlm";
  vndAmount?: string | number | bigint | null;
  indicativeFxRate?: string | null;
  vndLabelMode?: "locked" | "indicative";
  showNetwork?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
  tone?: "default" | "onDark";
  className?: string;
}

export function XlmAmount({
  amount,
  asset = "XLM",
  unit = "stroops",
  vndAmount,
  indicativeFxRate,
  vndLabelMode,
  showNetwork = false,
  size = "md",
  tone = "default",
  className,
}: XlmAmountProps) {
  return (
    <EscrowAmount
      amount={amount}
      asset={asset}
      unit={unit === "xlm" ? "decimal" : "base"}
      vndAmount={vndAmount}
      indicativeFxRate={indicativeFxRate}
      vndLabelMode={vndLabelMode}
      showNetwork={showNetwork}
      size={size}
      tone={tone}
      className={className}
    />
  );
}
