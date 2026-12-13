import React from "react";
import { RotateCcw, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { computeVndFromBaseUnits } from "@/lib/formatters";
import { TERMS } from "@/lib/terminology";
import { cn } from "@/lib/utils";

export interface PayoutSplitSummaryProps {
  asset: string;
  totalBaseUnits: string;
  buyerBaseUnits: string;
  fxRateNum?: string | null;
  fxRateDen?: string | null;
  vndTotal?: string | null;
  needsReturn?: boolean;
  className?: string;
}

function parseBigIntSafe(raw: string | null | undefined): bigint {
  if (!raw) return 0n;
  const clean = raw.trim();
  if (!/^-?\d+$/.test(clean)) return 0n;
  try {
    return BigInt(clean);
  } catch {
    return 0n;
  }
}

function formatSharePercent(part: bigint, total: bigint): string {
  if (total <= 0n) return "0%";
  const tenths = (part * 1000n) / total;
  const whole = tenths / 10n;
  const rem = tenths % 10n;
  return rem === 0n ? `${whole.toString()}%` : `${whole.toString()},${rem.toString()}%`;
}

export function PayoutSplitSummary({
  asset,
  totalBaseUnits,
  buyerBaseUnits,
  fxRateNum,
  fxRateDen = "1",
  vndTotal,
  needsReturn,
  className,
}: PayoutSplitSummaryProps): React.JSX.Element {
  const assetCode = (asset || "USDC").toUpperCase();
  const total = parseBigIntSafe(totalBaseUnits);
  const rawBuyer = parseBigIntSafe(buyerBaseUnits);
  const buyer = rawBuyer < 0n ? 0n : rawBuyer > total ? total : rawBuyer;
  const seller = total > buyer ? total - buyer : 0n;

  const hasLockedVnd =
    vndTotal !== undefined && vndTotal !== null && parseBigIntSafe(vndTotal) > 0n;
  const vndTotalBig = hasLockedVnd ? parseBigIntSafe(vndTotal) : 0n;

  let buyerVnd: string | null = null;
  let sellerVnd: string | null = null;
  const vndMode: "locked" | "indicative" = hasLockedVnd ? "locked" : "indicative";

  if (hasLockedVnd && total > 0n) {
    const bVnd = (vndTotalBig * buyer) / total;
    const sVnd = vndTotalBig > bVnd ? vndTotalBig - bVnd : 0n;
    buyerVnd = bVnd.toString();
    sellerVnd = sVnd.toString();
  } else if (fxRateNum) {
    const den = fxRateDen || "1";
    const bEst = computeVndFromBaseUnits(buyer, fxRateNum, den);
    const sEst = computeVndFromBaseUnits(seller, fxRateNum, den);
    buyerVnd = bEst !== "0" || buyer === 0n ? bEst : null;
    sellerVnd = sEst !== "0" || seller === 0n ? sEst : null;
  }

  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-surface-low/60 p-4 space-y-3",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 pb-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-vpay-ink">
          <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
          <span>Phân bổ khoản tiền ký quỹ</span>
        </div>
        {needsReturn !== undefined && (
          <Badge
            variant={needsReturn ? "warning" : "secondary"}
            className="text-[11px]"
          >
            {needsReturn ? (
              <>
                <RotateCcw className="h-3 w-3" />
                Yêu cầu hoàn trả hàng
              </>
            ) : (
              "Không yêu cầu hoàn hàng"
            )}
          </Badge>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface-lowest p-3 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-vpay-muted">
              Người mua ({TERMS.REFUND})
            </span>
            <span className="font-mono-tabular rounded bg-surface-low px-1.5 py-0.5 text-[11px] font-semibold text-vpay-ink">
              {formatSharePercent(buyer, total)}
            </span>
          </div>
          <div className="mt-1.5">
            <EscrowAmount
              amount={buyer}
              asset={assetCode}
              vndAmount={buyerVnd}
              vndLabelMode={vndMode}
              size="md"
            />
          </div>
        </div>

        <div className="rounded-lg border border-border bg-surface-lowest p-3 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-vpay-muted">
              Người bán ({TERMS.RELEASE})
            </span>
            <span className="font-mono-tabular rounded bg-surface-low px-1.5 py-0.5 text-[11px] font-semibold text-vpay-ink">
              {formatSharePercent(seller, total)}
            </span>
          </div>
          <div className="mt-1.5">
            <EscrowAmount
              amount={seller}
              asset={assetCode}
              vndAmount={sellerVnd}
              vndLabelMode={vndMode}
              size="md"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-vpay-muted">
        <span>Tổng giá trị hợp đồng</span>
        <EscrowAmount
          amount={total}
          asset={assetCode}
          vndAmount={hasLockedVnd ? vndTotalBig : undefined}
          indicativeFxRate={hasLockedVnd ? undefined : fxRateNum}
          indicativeFxDen={fxRateDen}
          vndLabelMode={vndMode}
          size="sm"
          className="items-end text-right"
        />
      </div>
    </div>
  );
}
