"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Bell, CheckCheck, Settings } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatRelativeUnixVi } from "@/lib/formatters";
import { safeInternalHref, VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { useOptionalNotifications } from "./NotificationProvider";
import { getNotificationIcon, PRIORITY_LABELS } from "./notification-meta";

interface NotificationBellPopoverProps {
  inboxHref?: string;
  settingsHref?: string;
  darkSurface?: boolean;
}

export function NotificationBellPopover({
  inboxHref = VPAY_ROUTES.APP_NOTIFICATIONS,
  settingsHref = VPAY_ROUTES.APP_SETTINGS,
  darkSurface = false,
}: NotificationBellPopoverProps) {
  const router = useRouter();
  const ctx = useOptionalNotifications();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"ALL" | "UNREAD">("ALL");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!ctx) {
    return (
      <Button
        variant="ghost"
        size="icon"
        asChild
        className={cn(
          "relative h-9 w-9",
          darkSurface
            ? "text-white/80 hover:bg-white/10 hover:text-white"
            : "text-vpay-muted hover:text-vpay-ink"
        )}
      >
        <Link href={inboxHref} aria-label="Thông báo">
          <Bell className="h-4 w-4" />
        </Link>
      </Button>
    );
  }

  const { recent, unreadCount, urgentCount, markRead, markAllRead, refresh } = ctx;
  const visible =
    tab === "UNREAD" ? recent.filter((item) => !item.read) : recent;

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={
          unreadCount > 0
            ? `Thông báo (${unreadCount} chưa đọc)`
            : "Thông báo"
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void refresh();
        }}
        className={cn(
          "relative h-9 w-9",
          darkSurface
            ? "text-white/85 hover:bg-white/10 hover:text-white"
            : "text-vpay-muted hover:text-vpay-ink"
        )}
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span
            className={cn(
              "absolute -right-0.5 -top-0.5 flex min-w-[18px] items-center justify-center rounded-full px-1 py-0.5 font-mono-tabular text-[10px] font-bold leading-none text-white ring-2",
              urgentCount > 0 ? "bg-vpay-danger" : "bg-vpay-emerald",
              darkSurface ? "ring-primary" : "ring-surface-lowest"
            )}
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Button>

      {open && (
        <div
          role="dialog"
          aria-label="Hộp thông báo nhanh"
          className="absolute right-0 top-11 z-50 w-[calc(100vw-2rem)] max-w-sm overflow-hidden rounded-xl border border-border bg-surface-lowest text-vpay-ink shadow-elevated sm:w-96"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-vpay-ink">Thông báo</span>
              {unreadCount > 0 && (
                <Badge variant="emerald" className="font-mono-tabular text-[10px]">
                  {unreadCount} mới
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs text-vpay-emerald hover:text-vpay-emerald-deep"
                  onClick={() => void markAllRead()}
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Đọc tất cả
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                asChild
                className="h-7 w-7 text-vpay-muted hover:text-vpay-ink"
              >
                <Link
                  href={settingsHref}
                  onClick={() => setOpen(false)}
                  aria-label="Cài đặt thông báo"
                >
                  <Settings className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          </div>

          <div className="flex gap-1 border-b border-border bg-surface-low/60 px-3 py-1.5">
            <button
              type="button"
              onClick={() => setTab("ALL")}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                tab === "ALL"
                  ? "bg-surface-lowest text-vpay-ink shadow-sm"
                  : "text-vpay-muted hover:text-vpay-ink"
              )}
            >
              Gần đây
            </button>
            <button
              type="button"
              onClick={() => setTab("UNREAD")}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                tab === "UNREAD"
                  ? "bg-surface-lowest text-vpay-ink shadow-sm"
                  : "text-vpay-muted hover:text-vpay-ink"
              )}
            >
              Chưa đọc ({unreadCount})
            </button>
          </div>

          <div className="max-h-96 divide-y divide-border overflow-y-auto">
            {visible.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell className="mx-auto mb-2 h-6 w-6 text-vpay-muted/60" />
                <p className="text-xs font-semibold text-vpay-ink">
                  {tab === "UNREAD"
                    ? "Không có thông báo chưa đọc"
                    : "Chưa có thông báo nào"}
                </p>
                <p className="mt-1 text-[11px] text-vpay-muted">
                  Các cập nhật ký quỹ, vận chuyển và thời hạn sẽ hiện tại đây.
                </p>
              </div>
            ) : (
              visible.map((item) => {
                const { icon: Icon, iconBgClass } = getNotificationIcon(
                  item.category,
                  item.kind
                );
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (!item.read) void markRead(item.id);
                      setOpen(false);
                      router.push(safeInternalHref(item.href, inboxHref));
                    }}
                    className={cn(
                      "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-low/80",
                      !item.read && "bg-surface-low/50"
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                        iconBgClass
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={cn(
                            "line-clamp-1 text-xs",
                            !item.read
                              ? "font-bold text-vpay-ink"
                              : "font-semibold text-vpay-ink/85"
                          )}
                        >
                          {item.title}
                        </span>
                        {!item.read && (
                          <span
                            className="mt-1 h-2 w-2 shrink-0 rounded-full bg-vpay-emerald"
                            aria-label="Chưa đọc"
                          />
                        )}
                      </div>
                      <p className="line-clamp-2 text-[11px] leading-relaxed text-vpay-muted">
                        {item.message}
                      </p>
                      <div className="flex items-center gap-2 text-[10px] text-vpay-muted">
                        <span className="font-mono-tabular">
                          {formatRelativeUnixVi(item.createdAt)}
                        </span>
                        {item.priority !== "NORMAL" && (
                          <Badge
                            variant={
                              item.priority === "URGENT" ? "destructive" : "warning"
                            }
                            className="px-1.5 py-0 text-[9px]"
                          >
                            {PRIORITY_LABELS[item.priority]}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t border-border bg-surface-low/40 px-4 py-2.5">
            <Link
              href={inboxHref}
              onClick={() => setOpen(false)}
              className="flex items-center justify-between text-xs font-semibold text-vpay-emerald hover:underline"
            >
              <span>Xem tất cả thông báo</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
