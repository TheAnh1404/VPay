"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { escrowService } from "@/services/escrow.service";
import { useToast, type ToastTone } from "@/components/ui/toast";
import type { VPayNotification } from "@/types/vpay";

export type NotificationSyncEvent =
  | { seq: number; type: "markRead"; id: string; readAt: number }
  | { seq: number; type: "markAllRead"; category?: string; readAt: number }
  | { seq: number; type: "archive"; id: string }
  | { seq: number; type: "sse"; item: VPayNotification }
  | { seq: number; type: "refresh" };

interface NotificationContextValue {
  recent: VPayNotification[];
  unreadCount: number;
  urgentCount: number;
  loading: boolean;
  connected: boolean;
  lastEvent: NotificationSyncEvent | null;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: (category?: string) => Promise<void>;
  archive: (id: string) => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error("useNotifications must be used inside NotificationProvider");
  }
  return ctx;
}

export function useOptionalNotifications() {
  return useContext(NotificationContext);
}

function toneForNotification(item: VPayNotification): ToastTone {
  if (
    item.priority === "URGENT" ||
    item.category === "DISPUTE" ||
    item.category === "SECURITY"
  ) {
    return "destructive";
  }
  if (item.priority === "HIGH" || item.category === "SHIPPING") {
    return "warning";
  }
  if (item.category === "ESCROW") {
    return "emerald";
  }
  return "default";
}

const MAX_SEEN_IDS = 500;

function recordSeenId(seen: Set<string>, id: string) {
  if (seen.has(id)) {
    seen.delete(id);
  }
  seen.add(id);
  while (seen.size > MAX_SEEN_IDS) {
    const oldest = seen.values().next().value;
    if (oldest === undefined) break;
    seen.delete(oldest);
  }
}

export function NotificationProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: React.ReactNode;
}) {
  const { pushToast } = useToast();
  const [recent, setRecent] = useState<VPayNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [urgentCount, setUrgentCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<NotificationSyncEvent | null>(null);

  const seenIdsRef = useRef<Set<string>>(new Set());
  const toastEnabledRef = useRef(true);
  const browserPushRef = useRef(false);
  const unreadCountRef = useRef(0);
  const urgentCountRef = useRef(0);
  const sseCounterRef = useRef(0);
  const refreshSeqRef = useRef(0);
  const eventSeqRef = useRef(0);

  const emitEvent = useCallback(
    (
      payload:
        | { type: "markRead"; id: string; readAt: number }
        | { type: "markAllRead"; category?: string; readAt: number }
        | { type: "archive"; id: string }
        | { type: "sse"; item: VPayNotification }
        | { type: "refresh" }
    ) => {
      const seq = ++eventSeqRef.current;
      setLastEvent({ seq, ...payload });
    },
    []
  );

  useEffect(() => {
    unreadCountRef.current = unreadCount;
  }, [unreadCount]);

  useEffect(() => {
    urgentCountRef.current = urgentCount;
  }, [urgentCount]);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const seq = ++refreshSeqRef.current;
    const sseAtStart = sseCounterRef.current;
    setLoading(true);
    try {
      const res = await escrowService.getNotificationInbox({ limit: 8 });
      if (seq !== refreshSeqRef.current) return;
      setRecent(res.items);
      setUnreadCount(res.unreadCount);
      setUrgentCount(res.urgentCount);
      unreadCountRef.current = res.unreadCount;
      urgentCountRef.current = res.urgentCount;
      for (const item of res.items) {
        recordSeenId(seenIdsRef.current, item.id);
      }
      emitEvent({ type: "refresh" });
      if (sseCounterRef.current !== sseAtStart) {
        // An SSE event arrived while the inbox fetch was in flight; re-sync once so counts stay exact.
        void escrowService
          .getNotificationInbox({ limit: 8 })
          .then((latest) => {
            if (seq !== refreshSeqRef.current) return;
            setRecent(latest.items);
            setUnreadCount(latest.unreadCount);
            setUrgentCount(latest.urgentCount);
            unreadCountRef.current = latest.unreadCount;
            urgentCountRef.current = latest.urgentCount;
            for (const item of latest.items) {
              recordSeenId(seenIdsRef.current, item.id);
            }
            emitEvent({ type: "refresh" });
          })
          .catch(() => {});
      }
    } catch {
      // Non-fatal background sync error
    } finally {
      if (seq === refreshSeqRef.current) {
        setLoading(false);
      }
    }
  }, [emitEvent, enabled]);

  useEffect(() => {
    if (!enabled) {
      seenIdsRef.current.clear();
      setRecent([]);
      setUnreadCount(0);
      setUrgentCount(0);
      unreadCountRef.current = 0;
      urgentCountRef.current = 0;
      setConnected(false);
      setLastEvent(null);
      return;
    }

    void refresh();

    escrowService
      .getNotificationPreferences()
      .then((prefs) => {
        toastEnabledRef.current = prefs.channels?.inAppToast ?? true;
        browserPushRef.current = prefs.channels?.browserPush ?? false;
      })
      .catch(() => {});

    let eventSource: EventSource | null = null;
    if (typeof window !== "undefined" && typeof EventSource !== "undefined") {
      eventSource = new EventSource("/api/v1/notifications/stream", {
        withCredentials: true,
      });
      eventSource.addEventListener("ready", () => {
        setConnected(true);
      });
      eventSource.addEventListener("notification", (event) => {
        try {
          const item = JSON.parse(
            (event as MessageEvent<string>).data
          ) as VPayNotification;
          if (!item?.id || seenIdsRef.current.has(item.id)) return;
          recordSeenId(seenIdsRef.current, item.id);
          sseCounterRef.current += 1;
          setRecent((prev) =>
            [item, ...prev.filter((p) => p.id !== item.id)].slice(0, 8)
          );
          if (!item.read) {
            setUnreadCount((c) => {
              const next = c + 1;
              unreadCountRef.current = next;
              return next;
            });
            if (item.priority === "URGENT") {
              setUrgentCount((c) => {
                const next = c + 1;
                urgentCountRef.current = next;
                return next;
              });
            }
          }
          emitEvent({ type: "sse", item });

          if (toastEnabledRef.current) {
            pushToast({
              id: item.id,
              title: item.title,
              description: item.message,
              tone: toneForNotification(item),
              href: item.href,
              actionLabel: "Mở ngay →",
            });
          }

          if (
            browserPushRef.current &&
            typeof Notification !== "undefined" &&
            Notification.permission === "granted" &&
            document.visibilityState !== "visible"
          ) {
            new Notification(item.title, { body: item.message });
          }
        } catch {
          // Ignore malformed SSE payload
        }
      });
      eventSource.onerror = () => {
        setConnected(false);
      };
    }

    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void escrowService
          .getUnreadNotificationCount()
          .then((summary) => {
            const changed =
              summary.unreadCount !== unreadCountRef.current ||
              summary.urgentCount !== urgentCountRef.current;
            setUnreadCount(summary.unreadCount);
            setUrgentCount(summary.urgentCount);
            unreadCountRef.current = summary.unreadCount;
            urgentCountRef.current = summary.urgentCount;
            if (changed) {
              void refresh();
            }
          })
          .catch(() => {});
      }
    }, 25000);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      eventSource?.close();
      setConnected(false);
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [emitEvent, enabled, pushToast, refresh]);

  const markRead = useCallback(
    async (id: string) => {
      const readAt = Math.floor(Date.now() / 1000);
      setRecent((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, read: true, readAt } : item
        )
      );
      setUnreadCount((c) => {
        const next = Math.max(0, c - 1);
        unreadCountRef.current = next;
        return next;
      });
      emitEvent({ type: "markRead", id, readAt });
      try {
        const summary = await escrowService.markNotificationRead(id);
        setUnreadCount(summary.unreadCount);
        setUrgentCount(summary.urgentCount);
        unreadCountRef.current = summary.unreadCount;
        urgentCountRef.current = summary.urgentCount;
      } catch {
        void refresh();
      }
    },
    [emitEvent, refresh]
  );

  const markAllRead = useCallback(
    async (category?: string) => {
      const readAt = Math.floor(Date.now() / 1000);
      setRecent((prev) =>
        prev.map((item) =>
          !category || category === "ALL" || item.category === category
            ? { ...item, read: true, readAt }
            : item
        )
      );
      if (!category || category === "ALL") {
        setUnreadCount(0);
        setUrgentCount(0);
        unreadCountRef.current = 0;
        urgentCountRef.current = 0;
      }
      emitEvent({ type: "markAllRead", category, readAt });
      try {
        const summary = await escrowService.markAllNotificationsRead(category);
        setUnreadCount(summary.unreadCount);
        setUrgentCount(summary.urgentCount);
        unreadCountRef.current = summary.unreadCount;
        urgentCountRef.current = summary.urgentCount;
      } catch {
        void refresh();
      }
    },
    [emitEvent, refresh]
  );

  const archive = useCallback(
    async (id: string) => {
      setRecent((prev) => prev.filter((item) => item.id !== id));
      emitEvent({ type: "archive", id });
      try {
        const summary = await escrowService.archiveNotification(id);
        setUnreadCount(summary.unreadCount);
        setUrgentCount(summary.urgentCount);
        unreadCountRef.current = summary.unreadCount;
        urgentCountRef.current = summary.urgentCount;
      } catch {
        void refresh();
      }
    },
    [emitEvent, refresh]
  );

  const value = useMemo(
    () => ({
      recent,
      unreadCount,
      urgentCount,
      loading,
      connected,
      lastEvent,
      refresh,
      markRead,
      markAllRead,
      archive,
    }),
    [
      recent,
      unreadCount,
      urgentCount,
      loading,
      connected,
      lastEvent,
      refresh,
      markRead,
      markAllRead,
      archive,
    ]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}
