"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import Link from "next/link";
import { AlertTriangle, Bell, CheckCircle2, Info, X } from "lucide-react";
import { safeInternalHref } from "@/lib/routes";
import { cn } from "@/lib/utils";

export type ToastTone = "default" | "emerald" | "warning" | "destructive";

export interface ToastInput {
  id?: string;
  title: string;
  description?: string;
  tone?: ToastTone;
  href?: string;
  onAction?: () => void;
  actionLabel?: string;
  durationMs?: number;
}

interface ToastRecord extends ToastInput {
  id: string;
  tone: ToastTone;
}

interface ToastContextValue {
  pushToast: (input: ToastInput) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      pushToast: () => {},
      dismissToast: () => {},
    };
  }
  return ctx;
}

const TONE_STYLES: Record<
  ToastTone,
  { border: string; iconBg: string; icon: React.ComponentType<{ className?: string }> }
> = {
  default: {
    border: "border-border",
    iconBg: "bg-surface-container text-vpay-ink",
    icon: Bell,
  },
  emerald: {
    border: "border-vpay-emerald/35",
    iconBg: "bg-vpay-emerald/15 text-vpay-emerald",
    icon: CheckCircle2,
  },
  warning: {
    border: "border-amber-500/40",
    iconBg: "bg-amber-500/15 text-amber-700",
    icon: Info,
  },
  destructive: {
    border: "border-vpay-danger/40",
    iconBg: "bg-vpay-danger/15 text-vpay-danger",
    icon: AlertTriangle,
  },
};

export function ToastProvider({
  children,
  bottomOffset,
}: {
  children: React.ReactNode;
  bottomOffset?: string;
}) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (input: ToastInput) => {
      const id =
        input.id ||
        `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const record: ToastRecord = {
        ...input,
        id,
        tone: input.tone ?? "default",
      };
      setToasts((prev) => [record, ...prev.filter((t) => t.id !== id)].slice(0, 4));
      const duration = input.durationMs ?? 6000;
      if (duration > 0 && typeof window !== "undefined") {
        window.setTimeout(() => dismissToast(id), duration);
      }
    },
    [dismissToast]
  );

  const value = useMemo(
    () => ({ pushToast, dismissToast }),
    [pushToast, dismissToast]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-label="Thông báo mới"
        style={
          bottomOffset
            ? ({ "--vpay-toast-bottom": bottomOffset } as React.CSSProperties)
            : undefined
        }
        className="pointer-events-none fixed bottom-[var(--vpay-toast-bottom,1.25rem)] right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5 sm:bottom-5 sm:right-5"
      >
        {toasts.map((toast) => {
          const style = TONE_STYLES[toast.tone];
          const Icon = style.icon;
          return (
            <div
              key={toast.id}
              role="status"
              className={cn(
                "pointer-events-auto flex items-start gap-3 rounded-xl border bg-surface-lowest p-3.5 shadow-elevated transition-all",
                style.border
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                  style.iconBg
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-bold text-vpay-ink">{toast.title}</p>
                {toast.description && (
                  <p className="line-clamp-2 text-xs leading-relaxed text-vpay-muted">
                    {toast.description}
                  </p>
                )}
                {toast.href ? (
                  <div className="pt-0.5">
                    <Link
                      href={safeInternalHref(toast.href)}
                      onClick={() => dismissToast(toast.id)}
                      className="text-xs font-semibold text-vpay-emerald hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                    >
                      {toast.actionLabel || "Xem chi tiết →"}
                    </Link>
                  </div>
                ) : toast.onAction ? (
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        toast.onAction?.();
                        dismissToast(toast.id);
                      }}
                      className="text-xs font-semibold text-vpay-emerald hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                    >
                      {toast.actionLabel || "Hoàn tác"}
                    </button>
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-vpay-muted transition-colors motion-reduce:transition-none hover:bg-surface-low hover:text-vpay-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Đóng thông báo"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
