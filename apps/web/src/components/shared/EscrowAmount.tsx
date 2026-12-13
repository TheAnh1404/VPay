import React from "react";
import {
  computeVndFromBaseUnits,
  formatAssetDecimal,
  formatAssetFromBaseUnits,
  formatVndInteger,
  type EscrowAssetCode,
} from "@/lib/formatters";
import { cn } from "@/lib/utils";

export interface EscrowAmountProps {
  /** Base units (10^-7) string/bigint OR decimal string when `unit="decimal"`. */
  amount: string | number | bigint;
  asset?: EscrowAssetCode | string;
  unit?: "base" | "decimal";
  /** Explicit VND integer string (locked quote or backend-provided VND value). */
  vndAmount?: string | number | bigint | null;
  /** Optional indicative FX rate (VND per 1 asset, numerator) when `vndAmount` is omitted. */
  indicativeFxRate?: string | null;
  /** Optional denominator for `indicativeFxRate` (defaults to "1"). */
  indicativeFxDen?: string | null;
  /** Distinguish locked VND quote vs indicative market conversion. */
  vndLabelMode?: "locked" | "indicative";
  /** Optional XLM network fee in stroops to show as a separate 3rd line. */
  networkFeeStroops?: string | null;
  showNetwork?: boolean;
  networkLabel?: string;
  size?: "sm" | "md" | "lg" | "xl";
  tone?: "default" | "onDark";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<EscrowAmountProps["size"]>, string> = {
  sm: "text-sm font-semibold",
  md: "text-base font-semibold",
  lg: "text-xl font-bold",
  xl: "text-2xl font-bold sm:text-3xl",
};

export function EscrowAmount({
  amount,
  asset = "USDC",
  unit = "base",
  vndAmount,
  indicativeFxRate,
  indicativeFxDen = "1",
  vndLabelMode = "indicative",
  networkFeeStroops,
  showNetwork = false,
  networkLabel = "Stellar Testnet",
  size = "md",
  tone = "default",
  className,
}: EscrowAmountProps) {
  const assetCode = (asset || "USDC").toUpperCase();
  const assetDisplay =
    unit === "decimal"
      ? formatAssetDecimal(
          typeof amount === "bigint" ? amount.toString() : amount,
          assetCode,
          { showUnit: true }
        )
      : formatAssetFromBaseUnits(amount, assetCode, { showUnit: true });

  let resolvedVnd: string | null = null;
  if (vndAmount !== undefined && vndAmount !== null && String(vndAmount) !== "") {
    resolvedVnd = formatVndInteger(vndAmount);
  } else if (unit === "base" && indicativeFxRate && assetCode === "USDC") {
    const est = computeVndFromBaseUnits(amount, indicativeFxRate, indicativeFxDen || "1");
    if (est !== "0") resolvedVnd = formatVndInteger(est);
  }

  const primaryColor = tone === "onDark" ? "text-white" : "text-vpay-ink";
  const assetColor =
    tone === "onDark" ? "text-vpay-emerald-soft" : "text-vpay-emerald-deep";
  const mutedColor = tone === "onDark" ? "text-white/75" : "text-vpay-muted";

  return (
    <div className={cn("inline-flex flex-col", className)}>
      {resolvedVnd ? (
        <>
          <span
            className={cn(
              "font-mono-tabular tracking-tight",
              primaryColor,
              SIZE_CLASSES[size]
            )}
          >
            {vndLabelMode === "locked" ? resolvedVnd : `≈ ${resolvedVnd}`}
          </span>
          <span className={cn("font-mono-tabular text-xs font-semibold", assetColor)}>
            {assetDisplay}
            {vndLabelMode === "locked" ? " (khóa tỷ giá)" : ""}
          </span>
        </>
      ) : (
        <span
          className={cn(
            "font-mono-tabular tracking-tight",
            primaryColor,
            SIZE_CLASSES[size]
          )}
        >
          {assetDisplay}
        </span>
      )}

      {networkFeeStroops && (
        <span className={cn("font-mono-tabular text-[11px] font-medium", mutedColor)}>
          Phí mạng: ~
          {formatAssetFromBaseUnits(networkFeeStroops, "XLM", { showUnit: true })}
        </span>
      )}

      {showNetwork && (
        <span className={cn("font-mono-tabular text-[11px] font-medium", mutedColor)}>
          {networkLabel} • {assetCode}
        </span>
      )}
    </div>
  );
}
