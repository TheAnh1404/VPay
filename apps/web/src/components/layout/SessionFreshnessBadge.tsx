"use client";

import React, { useEffect, useState } from "react";
import { Clock, Loader2, ShieldAlert, WalletCards } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const FRESH_LIMIT_MS = 10 * 60 * 1000;
const AMBER_THRESHOLD_MS = 8 * 60 * 1000;

export function getStaffReauthStorageKey(address?: string | null): string | null {
  return address ? `vpay:staff-reauth:${address}` : null;
}

export function readStaffReauthTimestamp(address?: string | null): number {
  if (typeof window === "undefined") return Date.now();
  const key = getStaffReauthStorageKey(address);
  if (!key) return Date.now();
  try {
    const raw = window.sessionStorage.getItem(key);
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    const now = Date.now();
    window.sessionStorage.setItem(key, String(now));
    return now;
  } catch {
    return Date.now();
  }
}

export function writeStaffReauthTimestamp(address?: string | null, timestamp = Date.now()): void {
  if (typeof window === "undefined") return;
  const key = getStaffReauthStorageKey(address);
  if (!key) return;
  try {
    window.sessionStorage.setItem(key, String(timestamp));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearStaffReauthTimestamp(address?: string | null): void {
  if (typeof window === "undefined") return;
  const key = getStaffReauthStorageKey(address);
  if (!key) return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

interface SessionFreshnessBadgeProps {
  lastVerifiedAt: number;
  reauthBusy: boolean;
  onReauth: () => void;
  variant?: "header" | "drawer";
}

export function SessionFreshnessBadge({
  lastVerifiedAt,
  reauthBusy,
  onReauth,
  variant = "header",
}: SessionFreshnessBadgeProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [lastVerifiedAt]);

  const elapsedMs = Math.max(0, now - lastVerifiedAt);
  const remainingMs = Math.max(0, FRESH_LIMIT_MS - elapsedMs);
  const remainingMin = Math.ceil(remainingMs / 60_000);

  const level: "fresh" | "amber" | "expired" =
    elapsedMs >= FRESH_LIMIT_MS
      ? "expired"
      : elapsedMs >= AMBER_THRESHOLD_MS
        ? "amber"
        : "fresh";

  const statusText =
    level === "expired"
      ? "Phiên quá 10 phút"
      : level === "amber"
        ? `Còn ~${remainingMin} phút`
        : `Phiên còn ${remainingMin}p`;

  if (variant === "drawer") {
    return (
      <div
        className={cn(
          "space-y-2 rounded-lg border p-3 text-xs",
          level === "expired"
            ? "border-vpay-danger/40 bg-vpay-danger-soft/40 text-vpay-danger"
            : level === "amber"
              ? "border-amber-500/40 bg-amber-50 text-amber-900"
              : "border-vpay-emerald/30 bg-vpay-emerald/5 text-vpay-emerald-deep"
        )}
      >
        <div className="flex items-center justify-between gap-2 font-semibold">
          <span className="inline-flex items-center gap-1.5">
            {level === "expired" ? (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Clock className="h-3.5 w-3.5 shrink-0" />
            )}
            {statusText}
          </span>
          <span className="font-mono-tabular text-[11px] opacity-80">≤ 10p</span>
        </div>
        <Button
          type="button"
          variant={level === "fresh" ? "outline" : "default"}
          size="sm"
          disabled={reauthBusy}
          onClick={onReauth}
          className="min-h-9 w-full"
        >
          {reauthBusy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <WalletCards className="h-3.5 w-3.5" />
          )}
          {reauthBusy ? "Đang xác thực…" : "Xác thực lại"}
        </Button>
      </div>
    );
  }

  return (
    <div className="hidden items-center gap-1.5 md:inline-flex">
      <span
        title={
          level === "expired"
            ? "Phiên xác thực đặc quyền đã quá 10 phút — bấm Xác thực lại trước khi ký thao tác."
            : level === "amber"
              ? "Phiên xác thực sắp hết 10 phút — nên xác thực lại."
              : "Phiên xác thực đặc quyền còn hiệu lực."
        }
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 font-mono-tabular text-xs font-medium",
          level === "expired"
            ? "border-red-400/50 bg-red-500/20 text-red-100"
            : level === "amber"
              ? "border-amber-400/50 bg-amber-500/20 text-amber-100"
              : "border-vpay-emerald/40 bg-vpay-emerald/15 text-vpay-emerald-soft"
        )}
      >
        {level === "expired" ? (
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Clock className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{statusText}</span>
      </span>

      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={reauthBusy}
        onClick={onReauth}
        className={cn(
          "min-h-9 h-9 border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white",
          level === "expired" && "border-red-300/60 bg-red-500/20 hover:bg-red-500/30",
          level === "amber" && "border-amber-300/60 bg-amber-500/20 hover:bg-amber-500/30"
        )}
      >
        {reauthBusy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <WalletCards className="h-3.5 w-3.5" />
        )}
        {reauthBusy ? "Đang ký…" : "Xác thực lại"}
      </Button>
    </div>
  );
}
