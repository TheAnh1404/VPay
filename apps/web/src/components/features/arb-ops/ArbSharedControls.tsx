"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Gavel,
  Inbox,
  Lock,
  RefreshCw,
  ShieldCheck,
  WalletCards,
  X,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  getSlaUrgency,
  type ArbCaseLoadError,
  type ArbPortfolioSummary,
  type SlaUrgencyLevel,
} from "@/components/features/arb-ops/arb-ops-data";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { errorMessage } from "@/lib/errors";
import { formatAssetFromBaseUnits, truncateMiddle } from "@/lib/formatters";
import { cn } from "@/lib/utils";

const FRESH_AUTH_TTL_SEC = 600;
const FRESH_AUTH_WARN_SEC = 480; // Warn proactively after 8 minutes (or when unknown)

function freshAuthStorageKey(address: string): string {
  return `vpay:arb:fresh-auth:${address}`;
}

export function recordFreshAuthNow(address: string): void {
  if (typeof window === "undefined" || !address) return;
  try {
    window.sessionStorage.setItem(
      freshAuthStorageKey(address),
      String(Math.floor(Date.now() / 1000))
    );
  } catch {
    // Ignore storage unavailability in private/restricted browsers
  }
}

export function clearFreshAuthRecord(address: string): void {
  if (typeof window === "undefined" || !address) return;
  try {
    window.sessionStorage.removeItem(freshAuthStorageKey(address));
  } catch {
    // Ignore
  }
}

export function getFreshAuthAgeSec(address: string): number | null {
  if (typeof window === "undefined" || !address) return null;
  try {
    const raw = window.sessionStorage.getItem(freshAuthStorageKey(address));
    if (!raw) return null;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || ts <= 0) return null;
    return Math.max(0, Math.floor(Date.now() / 1000) - ts);
  } catch {
    return null;
  }
}

export function CopyableId({
  value,
  label = "mã",
  head = 6,
  tail = 4,
  full = false,
  className,
}: {
  value: string;
  label?: string;
  head?: number;
  tail?: number;
  full?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-lg border border-border bg-surface-low pl-2 pr-0.5 text-xs text-vpay-ink",
        className
      )}
    >
      <code className="font-mono-tabular font-semibold">
        {full ? value : truncateMiddle(value, head, tail)}
      </code>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={`Sao chép ${label} ${value}`}
        title={`Sao chép ${label}`}
        className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md text-vpay-muted transition-colors hover:bg-surface-container hover:text-vpay-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-vpay-emerald" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
      </button>
    </span>
  );
}

const URGENCY_CLASSES: Record<SlaUrgencyLevel, string> = {
  expired: "border-vpay-danger bg-vpay-danger text-white font-semibold",
  critical:
    "border-vpay-danger/40 bg-vpay-danger-soft text-vpay-danger font-semibold",
  warning: "border-amber-500/40 bg-amber-50 text-amber-900 font-semibold",
  normal: "border-border bg-surface-container text-vpay-ink font-medium",
  none: "border-border bg-surface-low text-vpay-muted font-medium",
};

export function SlaUrgencyChip({
  dueUnix,
  className,
}: {
  dueUnix: number;
  className?: string;
}) {
  const urgency = getSlaUrgency(dueUnix);
  return (
    <span
      className={cn(
        "font-mono-tabular inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs",
        URGENCY_CLASSES[urgency.level],
        className
      )}
    >
      {urgency.level === "critical" || urgency.level === "expired" ? (
        <span
          className={cn(
            "h-1.5 w-1.5 rounded-full",
            urgency.level === "expired" ? "bg-white" : "bg-vpay-danger"
          )}
          aria-hidden="true"
        />
      ) : (
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{urgency.countdownLabel}</span>
    </span>
  );
}

export function ArbPartialLoadAlert({
  errors,
  onRetry,
  className,
}: {
  errors: ArbCaseLoadError[];
  onRetry: () => void;
  className?: string;
}) {
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const signature = errors.map((e) => e.id).join(",");

  if (errors.length === 0 || dismissedKey === signature) {
    return null;
  }

  return (
    <Alert
      variant="warning"
      role="status"
      className={cn("relative pr-12", className)}
    >
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>
        Chưa tải được chi tiết của {errors.length} hồ sơ phân xử
      </AlertTitle>
      <AlertDescription className="mt-1.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <span>
          Một số dữ liệu chi tiết ({errors.slice(0, 3).map((e) => truncateMiddle(e.id, 6, 4)).join(", ")}
          {errors.length > 3 ? ` và ${errors.length - 3} hồ sơ khác` : ""}) tạm
          thời bị gián đoạn. Thông tin tổng quan vẫn được giữ nguyên.
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="min-h-9 bg-surface-lowest"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Thử tải lại
        </Button>
      </AlertDescription>
      <button
        type="button"
        onClick={() => setDismissedKey(signature)}
        aria-label="Đóng cảnh báo tải thiếu hồ sơ"
        className="absolute right-2.5 top-2.5 inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-amber-900 transition-colors hover:bg-amber-200/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="h-4 w-4" />
      </button>
    </Alert>
  );
}

export function InlineReauthButton({
  address,
  connect,
  onReauthenticated,
  label = "Xác thực lại ví Varial ngay",
}: {
  address: string;
  connect: () => Promise<unknown>;
  onReauthenticated?: () => void;
  label?: string;
}) {
  const { pushToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleClick = async () => {
    setBusy(true);
    setErr(null);
    try {
      await connect();
      recordFreshAuthNow(address);
      onReauthenticated?.();
      pushToast({
        tone: "emerald",
        title: "Đã xác thực lại ví Varial",
        description: "Phiên ký đặc quyền mới có hiệu lực trong 10 phút.",
      });
    } catch (cause) {
      setErr(
        errorMessage(cause, "Không thể xác thực lại ví Varial. Vui lòng thử lại.")
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 pt-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => void handleClick()}
        className="min-h-9 bg-surface-lowest"
      >
        <WalletCards className="h-4 w-4" />
        {busy ? "Đang xác thực..." : label}
      </Button>
      {err && <p className="text-xs text-vpay-danger">{err}</p>}
    </div>
  );
}

export function FreshAuthPrompt({
  address,
  connect,
  reactiveRequired,
  onReauthenticated,
  title = "Xác thực lại trước khi ký",
}: {
  address: string;
  connect: () => Promise<unknown>;
  reactiveRequired?: boolean;
  onReauthenticated?: () => void;
  title?: string;
}) {
  const { pushToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [ageSec, setAgeSec] = useState<number | null>(() =>
    getFreshAuthAgeSec(address)
  );

  useEffect(() => {
    setAgeSec(getFreshAuthAgeSec(address));
    const timer = window.setInterval(() => {
      setAgeSec(getFreshAuthAgeSec(address));
    }, 15000);
    return () => window.clearInterval(timer);
  }, [address]);

  const isStale =
    reactiveRequired ||
    ageSec === null ||
    ageSec >= FRESH_AUTH_WARN_SEC;

  const remainingMin =
    ageSec !== null
      ? Math.max(0, Math.ceil((FRESH_AUTH_TTL_SEC - ageSec) / 60))
      : null;

  const handleReauth = async () => {
    setBusy(true);
    setReauthError(null);
    try {
      await connect();
      recordFreshAuthNow(address);
      setAgeSec(0);
      onReauthenticated?.();
      pushToast({
        tone: "emerald",
        title: "Đã xác thực lại ví Varial",
        description: "Phiên ký đặc quyền mới có hiệu lực trong 10 phút.",
      });
    } catch (err) {
      setReauthError(
        errorMessage(err, "Không thể xác thực lại ví Varial. Vui lòng thử lại.")
      );
    } finally {
      setBusy(false);
    }
  };

  if (!isStale && remainingMin !== null) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/5 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 font-medium text-vpay-emerald-deep">
          <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
          <span>
            Phiên xác thực đặc quyền còn hiệu lực (~{remainingMin} phút).
          </span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => void handleReauth()}
          className="min-h-9 text-xs text-vpay-emerald-deep hover:bg-vpay-emerald/10"
        >
          <WalletCards className="h-3.5 w-3.5" />
          {busy ? "Đang xác thực..." : "Làm mới phiên"}
        </Button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "space-y-3 rounded-xl border p-4 text-sm",
        reactiveRequired
          ? "border-vpay-danger/40 bg-vpay-danger-soft/40"
          : "border-amber-500/40 bg-amber-50/75"
      )}
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-semibold text-vpay-ink">
            <WalletCards
              className={cn(
                "h-4 w-4 shrink-0",
                reactiveRequired ? "text-vpay-danger" : "text-amber-700"
              )}
            />
            <span>{title}</span>
          </div>
          <p className="text-xs leading-relaxed text-vpay-muted">
            {reactiveRequired
              ? "Phiên xác thực đặc quyền (10 phút) đã hết hạn. Vui lòng ký xác thực lại ví Varial để tiếp tục gửi lệnh phân xử."
              : "Lệnh phân xử yêu cầu phiên đăng nhập mới (≤ 10 phút). Nếu bạn đăng nhập đã lâu, hãy xác thực lại ví Varial ngay trước khi ký để tránh gián đoạn."}
          </p>
        </div>

        <Button
          type="button"
          variant={reactiveRequired ? "destructive" : "outline"}
          size="sm"
          disabled={busy}
          onClick={() => void handleReauth()}
          className="min-h-10 shrink-0 bg-surface-lowest"
        >
          <WalletCards className="h-4 w-4" />
          {busy ? "Đang xác thực..." : "Xác thực lại ví Varial"}
        </Button>
      </div>

      {reauthError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs">{reauthError}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

export function ArbKpiCards({
  summary,
  fourthCard = "ready",
}: {
  summary: ArbPortfolioSummary;
  fourthCard?: "ready" | "resolved";
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div className="flex flex-col justify-between rounded-xl border border-border bg-surface-lowest p-4 shadow-card">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
              SLA sắp hết hạn
            </span>
            <div className="font-mono-tabular text-2xl font-bold text-vpay-ink">
              {String(summary.urgentSlaCount).padStart(2, "0")}
            </div>
          </div>
          <span
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
              summary.urgentSlaCount > 0
                ? "bg-vpay-danger-soft text-vpay-danger"
                : "bg-surface-low text-vpay-muted"
            )}
            aria-hidden="true"
          >
            <AlertTriangle className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[11px] font-semibold",
              summary.urgentSlaCount > 0
                ? "bg-vpay-danger-soft text-vpay-danger"
                : "bg-surface-low text-vpay-muted"
            )}
          >
            {summary.expiredSlaCount > 0
              ? `${summary.expiredSlaCount} đã quá hạn`
              : "Ngưỡng khẩn < 2 giờ"}
          </span>
          <span className="text-vpay-muted">Ưu tiên xử lý</span>
        </div>
      </div>

      <div className="flex flex-col justify-between rounded-xl border border-border bg-surface-lowest p-4 shadow-card">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
              Hồ sơ đang chờ
            </span>
            <div className="font-mono-tabular text-2xl font-bold text-vpay-ink">
              {String(summary.activeCount).padStart(2, "0")}
            </div>
          </div>
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-low text-vpay-ink"
            aria-hidden="true"
          >
            <Inbox className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-vpay-muted">
          <span>Chờ tiếp nhận: {summary.pendingAcceptCount}</span>
          <span>Mở trong hàng đợi</span>
        </div>
      </div>

      <div className="flex flex-col justify-between rounded-xl border border-border bg-surface-lowest p-4 shadow-card">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
              Tổng giá trị đang khóa
            </span>
            <EscrowAmount
              amount={summary.lockedUsdcMinor}
              asset="USDC"
              vndAmount={
                BigInt(summary.lockedVndTotal) > 0n
                  ? summary.lockedVndTotal
                  : undefined
              }
              vndLabelMode="indicative"
              size="md"
            />
          </div>
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-vpay-emerald/10 text-vpay-emerald"
            aria-hidden="true"
          >
            <Lock className="h-4 w-4" />
          </span>
        </div>
        {BigInt(summary.lockedXlmMinor) > 0n && (
          <div className="mt-2 font-mono-tabular text-[11px] text-vpay-muted">
            +{" "}
            {formatAssetFromBaseUnits(summary.lockedXlmMinor, "XLM", {
              showUnit: true,
            })}
          </div>
        )}
      </div>

      <div className="flex flex-col justify-between rounded-xl border border-border bg-surface-lowest p-4 shadow-card">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
              {fourthCard === "ready"
                ? "Sẵn sàng phán quyết"
                : "Đã quyết toán"}
            </span>
            <div className="font-mono-tabular text-2xl font-bold text-vpay-ink">
              {String(
                fourthCard === "ready"
                  ? summary.readyToDecideCount
                  : summary.resolvedCount
              ).padStart(2, "0")}
            </div>
          </div>
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-vpay-lime text-vpay-lime-ink"
            aria-hidden="true"
          >
            <Gavel className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-vpay-muted">
          <span>
            {fourthCard === "ready"
              ? "Đủ điều kiện ký phán quyết"
              : `Đang mở: ${summary.activeCount} hồ sơ`}
          </span>
        </div>
      </div>
    </div>
  );
}

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export function ArbBreadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav aria-label="Đường dẫn trang" className="flex flex-wrap items-center gap-1.5 text-xs text-vpay-muted">
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <React.Fragment key={`${item.label}-${idx}`}>
            {idx > 0 && (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-vpay-muted/70" aria-hidden="true" />
            )}
            {item.href && !isLast ? (
              <Link
                href={item.href}
                className="font-medium text-vpay-muted transition-colors hover:text-vpay-ink hover:underline"
              >
                {item.label}
              </Link>
            ) : (
              <span
                aria-current={isLast ? "page" : undefined}
                className={cn(isLast ? "font-semibold text-vpay-ink" : "font-medium")}
              >
                {item.label}
              </span>
            )}
          </React.Fragment>
        );
      })}
    </nav>
  );
}
