"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Archive,
  ArrowRight,
  Bell,
  Check,
  CheckCheck,
  RefreshCw,
  Search,
  Settings,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { useOptionalNotifications } from "@/components/features/notifications/NotificationProvider";
import {
  getCategoryMeta,
  getNotificationIcon,
  PRIORITY_LABELS,
} from "@/components/features/notifications/notification-meta";
import { errorMessage } from "@/lib/errors";
import {
  formatRelativeUnixVi,
  formatUnixTimestampVi,
  getNotificationDateGroup,
  truncateMiddle,
} from "@/lib/formatters";
import { safeInternalHref, VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { escrowService } from "@/services/escrow.service";
import type { VPayNotification } from "@/types/vpay";

type NotificationTab =
  | "ALL"
  | "UNREAD"
  | "ESCROW"
  | "SHIPPING"
  | "DISPUTE"
  | "FINANCE"
  | "SECURITY"
  | "SYSTEM";

const CATEGORY_TABS: Array<{ value: NotificationTab; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "UNREAD", label: "Chưa đọc" },
  { value: "ESCROW", label: "Ký quỹ" },
  { value: "SHIPPING", label: "Vận chuyển" },
  { value: "DISPUTE", label: "Khiếu nại" },
  { value: "FINANCE", label: "Tài chính" },
  { value: "SECURITY", label: "Bảo mật" },
  { value: "SYSTEM", label: "Hệ thống" },
];

const PAGE_SIZE = 25;
const ARCHIVE_UNDO_MS = 5000;

export function NotificationsClient({
  hideSettingsLink = false,
}: {
  hideSettingsLink?: boolean;
}) {
  const ctx = useOptionalNotifications();
  const { pushToast } = useToast();
  const [items, setItems] = useState<VPayNotification[]>([]);
  const [localUnreadCount, setLocalUnreadCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [activeTab, setActiveTab] = useState<NotificationTab>("ALL");
  const [priorityFilter, setPriorityFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const pendingArchivesRef = useRef<
    Map<string, { timer: number; commit: () => void }>
  >(new Map());
  const lastAppliedSeqRef = useRef<number>(0);

  const unreadCount = ctx ? ctx.unreadCount : localUnreadCount;

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(searchQuery.trim()), 250);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  // Flush any pending archive-with-undo timers on unmount so archives aren't dropped on route change.
  useEffect(() => {
    const pendingMap = pendingArchivesRef.current;
    return () => {
      for (const entry of pendingMap.values()) {
        window.clearTimeout(entry.timer);
        entry.commit();
      }
      pendingMap.clear();
    };
  }, []);

  const fetchInbox = useCallback(
    async (opts: { offset?: number; append?: boolean; silent?: boolean } = {}) => {
      const offset = opts.offset ?? 0;
      if (opts.append) setLoadingMore(true);
      else if (opts.silent) setRefreshing(true);
      else setLoading(true);
      setError("");

      try {
        const res = await escrowService.getNotificationInbox({
          category: activeTab === "UNREAD" ? "ALL" : activeTab,
          unreadOnly: activeTab === "UNREAD",
          priority: priorityFilter,
          q: debouncedQuery || undefined,
          limit: PAGE_SIZE,
          offset,
        });
        const pendingIds = pendingArchivesRef.current;
        const filtered = res.items.filter((i) => !pendingIds.has(i.id));
        setItems((prev) => (opts.append ? [...prev, ...filtered] : filtered));
        setLocalUnreadCount(res.unreadCount);
        setTotal(res.total);
        setHasMore(res.hasMore);
      } catch (err) {
        setError(errorMessage(err, "Không thể tải danh sách thông báo."));
      } finally {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    },
    [activeTab, priorityFilter, debouncedQuery]
  );

  useEffect(() => {
    void fetchInbox({ offset: 0, append: false });
  }, [fetchInbox]);

  // Sync instantly with NotificationProvider events (bell markRead / markAllRead / archive / SSE).
  useEffect(() => {
    const ev = ctx?.lastEvent;
    if (!ev || ev.seq <= lastAppliedSeqRef.current) return;
    lastAppliedSeqRef.current = ev.seq;

    if (ev.type === "markRead") {
      setItems((prev) => {
        if (activeTab === "UNREAD") {
          return prev.filter((item) => item.id !== ev.id);
        }
        return prev.map((item) =>
          item.id === ev.id ? { ...item, read: true, readAt: ev.readAt } : item
        );
      });
    } else if (ev.type === "markAllRead") {
      const cat = ev.category;
      setItems((prev) => {
        if (activeTab === "UNREAD" && (!cat || cat === "ALL")) {
          return [];
        }
        return prev.map((item) =>
          !cat || cat === "ALL" || item.category === cat
            ? { ...item, read: true, readAt: ev.readAt }
            : item
        );
      });
    } else if (ev.type === "archive") {
      setItems((prev) => prev.filter((item) => item.id !== ev.id));
    } else if (ev.type === "sse") {
      const incoming = ev.item;
      if (pendingArchivesRef.current.has(incoming.id)) return;
      const matchesTab =
        activeTab === "ALL" ||
        (activeTab === "UNREAD" && !incoming.read) ||
        incoming.category === activeTab;
      const matchesPriority =
        priorityFilter === "ALL" || incoming.priority === priorityFilter;
      const q = debouncedQuery.toLowerCase();
      const matchesQuery =
        !q ||
        incoming.title.toLowerCase().includes(q) ||
        incoming.message.toLowerCase().includes(q) ||
        (incoming.deal?.toLowerCase().includes(q) ?? false);

      if (matchesTab && matchesPriority && matchesQuery) {
        setItems((prev) => [
          incoming,
          ...prev.filter((item) => item.id !== incoming.id),
        ]);
        setTotal((t) => t + 1);
      }
    }
  }, [activeTab, ctx?.lastEvent, debouncedQuery, priorityFilter]);

  const handleMarkRead = async (id: string) => {
    setItems((prev) =>
      activeTab === "UNREAD"
        ? prev.filter((item) => item.id !== id)
        : prev.map((item) =>
            item.id === id
              ? { ...item, read: true, readAt: Math.floor(Date.now() / 1000) }
              : item
          )
    );
    setLocalUnreadCount((c) => Math.max(0, c - 1));
    if (ctx) {
      await ctx.markRead(id);
    } else {
      await escrowService.markNotificationRead(id).catch(() => {});
    }
  };

  const handleMarkAllRead = async () => {
    const categoryArg =
      activeTab !== "ALL" && activeTab !== "UNREAD" ? activeTab : undefined;
    setItems((prev) =>
      activeTab === "UNREAD"
        ? []
        : prev.map((item) =>
            !categoryArg || item.category === categoryArg
              ? { ...item, read: true, readAt: Math.floor(Date.now() / 1000) }
              : item
          )
    );
    if (!categoryArg) setLocalUnreadCount(0);
    try {
      if (ctx) {
        await ctx.markAllRead(categoryArg);
      } else {
        const res = await escrowService.markAllNotificationsRead(categoryArg);
        setLocalUnreadCount(res.unreadCount);
      }
      if (activeTab !== "UNREAD") {
        void fetchInbox({ offset: 0, append: false, silent: true });
      }
    } catch (err) {
      pushToast({
        tone: "destructive",
        title: "Không thể đánh dấu đã đọc tất cả",
        description: errorMessage(err, "Vui lòng thử lại."),
      });
      void fetchInbox({ offset: 0, append: false, silent: true });
    }
  };

  const handleArchive = (target: VPayNotification) => {
    const existing = pendingArchivesRef.current.get(target.id);
    if (existing) {
      window.clearTimeout(existing.timer);
      pendingArchivesRef.current.delete(target.id);
    }

    setItems((prev) => prev.filter((item) => item.id !== target.id));
    setTotal((t) => Math.max(0, t - 1));
    if (!target.read) {
      setLocalUnreadCount((c) => Math.max(0, c - 1));
    }

    const commit = () => {
      pendingArchivesRef.current.delete(target.id);
      if (ctx) {
        void ctx.archive(target.id);
      } else {
        void escrowService.archiveNotification(target.id).catch(() => {});
      }
    };

    const timer = window.setTimeout(commit, ARCHIVE_UNDO_MS);
    pendingArchivesRef.current.set(target.id, { timer, commit });

    pushToast({
      id: `archive-${target.id}`,
      title: "Đã ẩn thông báo",
      description: target.title,
      tone: "default",
      durationMs: ARCHIVE_UNDO_MS,
      actionLabel: "Hoàn tác",
      onAction: () => {
        const entry = pendingArchivesRef.current.get(target.id);
        if (!entry) return;
        window.clearTimeout(entry.timer);
        pendingArchivesRef.current.delete(target.id);
        setItems((prev) => {
          if (prev.some((i) => i.id === target.id)) return prev;
          return [target, ...prev].sort((a, b) => b.createdAt - a.createdAt);
        });
        setTotal((t) => t + 1);
        if (!target.read) {
          setLocalUnreadCount((c) => c + 1);
        }
      },
    });
  };

  const grouped = useMemo(() => {
    const groups = new Map<string, VPayNotification[]>();
    for (const item of items) {
      const label = getNotificationDateGroup(item.createdAt);
      const list = groups.get(label) ?? [];
      list.push(item);
      groups.set(label, list);
    }
    return Array.from(groups.entries());
  }, [items]);

  const tabItems = useMemo(
    () =>
      CATEGORY_TABS.map((tab) => ({
        value: tab.value,
        label: tab.label,
        count: tab.value === "UNREAD" && unreadCount > 0 ? unreadCount : undefined,
      })),
    [unreadCount]
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="space-y-4 border-b border-border pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bell className="h-4 w-4 text-vpay-emerald" />
                Trung tâm thông báo ({total})
              </CardTitle>
              {unreadCount > 0 && (
                <Badge variant="emerald" className="font-mono-tabular text-[11px]">
                  {unreadCount} chưa đọc
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {unreadCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-9"
                  onClick={() => void handleMarkAllRead()}
                >
                  <CheckCheck className="h-4 w-4 text-vpay-emerald" />
                  Đọc tất cả
                </Button>
              )}
              {!hideSettingsLink && (
                <Button type="button" variant="outline" size="sm" asChild className="min-h-9">
                  <Link href={`${VPAY_ROUTES.APP_SETTINGS}#notifications`}>
                    <Settings className="h-4 w-4" />
                    Cài đặt nhận tin
                  </Link>
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9"
                disabled={refreshing}
                onClick={() => {
                  void fetchInbox({ offset: 0, append: false, silent: true });
                  void ctx?.refresh();
                }}
              >
                <RefreshCw
                  className={cn("h-4 w-4", refreshing && "animate-spin")}
                />
                Làm mới
              </Button>
            </div>
          </div>

          <SegmentedTabs
            value={activeTab}
            onValueChange={setActiveTab}
            items={tabItems}
            ariaLabel="Lọc thông báo theo danh mục"
            size="sm"
            className="w-full justify-start overflow-x-auto"
          />

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative md:col-span-8">
              <label htmlFor="notifications-search" className="sr-only">
                Tìm kiếm thông báo
              </label>
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-vpay-muted" />
              <Input
                id="notifications-search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo tiêu đề, nội dung hoặc mã giao dịch..."
                className="pl-9"
              />
            </div>
            <div className="md:col-span-4">
              <Select value={priorityFilter} onValueChange={setPriorityFilter}>
                <SelectTrigger aria-label="Lọc theo mức độ ưu tiên">
                  <SelectValue placeholder="Mức độ ưu tiên" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Tất cả mức độ</SelectItem>
                  <SelectItem value="URGENT">Khẩn cấp (Nhắc hạn / Bằng chứng)</SelectItem>
                  <SelectItem value="HIGH">Quan trọng</SelectItem>
                  <SelectItem value="NORMAL">Thông thường</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <div className="p-6">
              <StateDisplay variant="loading" />
            </div>
          ) : error ? (
            <div className="p-6">
              <StateDisplay
                variant="error"
                title="Không thể tải danh sách thông báo"
                description={error}
                onAction={() => void fetchInbox({ offset: 0, append: false })}
              />
            </div>
          ) : items.length === 0 ? (
            <div className="p-6">
              <StateDisplay
                variant="empty"
                compact
                title={
                  activeTab === "UNREAD"
                    ? "Bạn đã đọc hết thông báo"
                    : "Chưa có thông báo nào"
                }
                description={
                  activeTab === "UNREAD"
                    ? "Tất cả cập nhật quan trọng đều đã được đánh dấu đã đọc."
                    : "Các cập nhật ký quỹ, vận chuyển, khiếu nại và bảo mật sẽ hiển thị tại đây."
                }
                actionLabel={
                  activeTab !== "ALL" ? "Xem tất cả thông báo" : "Về tổng quan"
                }
                onAction={
                  activeTab !== "ALL" ? () => setActiveTab("ALL") : undefined
                }
                actionHref={
                  activeTab === "ALL" ? VPAY_ROUTES.APP_DASHBOARD : undefined
                }
              />
            </div>
          ) : (
            <div>
              {grouped.map(([groupLabel, groupItems]) => (
                <div key={groupLabel}>
                  <div className="border-b border-t border-border bg-surface-low/70 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-vpay-muted first:border-t-0 sm:px-5">
                    {groupLabel}
                  </div>
                  <div className="divide-y divide-border">
                    {groupItems.map((item) => {
                      const catMeta = getCategoryMeta(item.category);
                      const { icon: Icon, iconBgClass } = getNotificationIcon(
                        item.category,
                        item.kind
                      );
                      return (
                        <div
                          key={item.id}
                          className={cn(
                            "flex flex-col justify-between gap-3 p-4 transition-colors hover:bg-surface-low/60 sm:flex-row sm:items-center sm:p-5",
                            !item.read && "bg-surface-low/50"
                          )}
                        >
                          <div className="flex min-w-0 items-start gap-3.5">
                            <span
                              className={cn(
                                "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                                iconBgClass
                              )}
                            >
                              <Icon className="h-4 w-4" />
                            </span>

                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                {!item.read && (
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-full bg-vpay-emerald"
                                    aria-label="Chưa đọc"
                                  />
                                )}
                                <span
                                  className={cn(
                                    "text-sm text-vpay-ink",
                                    !item.read ? "font-bold" : "font-semibold"
                                  )}
                                >
                                  {item.title}
                                </span>
                                <Badge
                                  variant={catMeta.badgeVariant}
                                  className="text-[11px]"
                                >
                                  {catMeta.shortLabel}
                                </Badge>
                                {item.priority !== "NORMAL" && (
                                  <Badge
                                    variant={
                                      item.priority === "URGENT"
                                        ? "destructive"
                                        : "warning"
                                    }
                                    className="text-[11px]"
                                  >
                                    {PRIORITY_LABELS[item.priority]}
                                  </Badge>
                                )}
                              </div>

                              <p className="text-xs leading-relaxed text-vpay-muted">
                                {item.message}
                              </p>

                              <div className="flex flex-wrap items-center gap-3 text-[11px] text-vpay-muted">
                                <span
                                  className="font-mono-tabular"
                                  title={formatUnixTimestampVi(item.createdAt)}
                                >
                                  {formatRelativeUnixVi(item.createdAt)}
                                </span>
                                {item.deal && (
                                  <span className="font-mono-tabular">
                                    Mã đơn #{truncateMiddle(item.deal, 6, 4)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1.5 self-end sm:self-center">
                            {!item.read && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="min-h-9 px-2.5 text-xs text-vpay-emerald hover:text-vpay-emerald-deep"
                                onClick={() => void handleMarkRead(item.id)}
                                title="Đánh dấu đã đọc"
                              >
                                <Check className="h-3.5 w-3.5" />
                                Đã đọc
                              </Button>
                            )}
                            <Button
                              asChild
                              size="sm"
                              variant={item.read ? "outline" : "default"}
                              className="min-h-9"
                            >
                              <Link
                                href={safeInternalHref(item.href, VPAY_ROUTES.APP_DASHBOARD)}
                                onClick={() => {
                                  if (!item.read) void handleMarkRead(item.id);
                                }}
                              >
                                Mở chi tiết
                                <ArrowRight className="h-3.5 w-3.5" />
                              </Link>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-9 w-9 text-vpay-muted hover:text-vpay-ink"
                              onClick={() => handleArchive(item)}
                              title="Ẩn thông báo"
                              aria-label="Ẩn thông báo"
                            >
                              <Archive className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              {hasMore && (
                <div className="border-t border-border p-4 text-center">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-9"
                    disabled={loadingMore}
                    onClick={() =>
                      void fetchInbox({ offset: items.length, append: true })
                    }
                  >
                    {loadingMore ? "Đang tải thêm..." : "Xem thêm thông báo"}
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
