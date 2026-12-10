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

interface NotificationContextValue {
  recent: VPayNotification[];
  unreadCount: number;
  urgentCount: number;
  loading: boolean;
  connected: boolean;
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
  if (item.priority === "URGENT" || item.category === "DISPUTE" || item.category === "SECURITY") {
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

  const seenIdsRef = useRef<Set<string>>(new Set());
  const toastEnabledRef = useRef(true);
  const browserPushRef = useRef(false);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const res = await escrowService.getNotificationInbox({ limit: 8 });
      setRecent(res.items);
      setUnreadCount(res.unreadCount);
      setUrgentCount(res.urgentCount);
      for (const item of res.items) {
        seenIdsRef.current.add(item.id);
      }
    } catch {
      // Non-fatal background sync error
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setRecent([]);
      setUnreadCount(0);
      setUrgentCount(0);
      setConnected(false);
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
          const item = JSON.parse((event as MessageEvent<string>).data) as VPayNotification;
          if (!item?.id || seenIdsRef.current.has(item.id)) return;
          seenIdsRef.current.add(item.id);
          setRecent((prev) => [item, ...prev.filter((p) => p.id !== item.id)].slice(0, 8));
          setUnreadCount((c) => c + 1);
          if (item.priority === "URGENT") {
            setUrgentCount((c) => c + 1);
          }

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
            setUnreadCount((prev) => {
              if (summary.unreadCount > prev) {
                void refresh();
              }
              return summary.unreadCount;
            });
            setUrgentCount(summary.urgentCount);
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
  }, [enabled, pushToast, refresh]);

  const markRead = useCallback(
    async (id: string) => {
      setRecent((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, read: true, readAt: Math.floor(Date.now() / 1000) } : item
        )
      );
      try {
        const summary = await escrowService.markNotificationRead(id);
        setUnreadCount(summary.unreadCount);
        setUrgentCount(summary.urgentCount);
      } catch {
        void refresh();
      }
    },
    [refresh]
  );

  const markAllRead = useCallback(
    async (category?: string) => {
      setRecent((prev) =>
        prev.map((item) =>
          !category || category === "ALL" || item.category === category
            ? { ...item, read: true, readAt: Math.floor(Date.now() / 1000) }
            : item
        )
      );
      try {
        const summary = await escrowService.markAllNotificationsRead(category);
        setUnreadCount(summary.unreadCount);
        setUrgentCount(summary.urgentCount);
      } catch {
        void refresh();
      }
    },
    [refresh]
  );

  const archive = useCallback(
    async (id: string) => {
      setRecent((prev) => prev.filter((item) => item.id !== id));
      try {
        const summary = await escrowService.archiveNotification(id);
        setUnreadCount(summary.unreadCount);
        setUrgentCount(summary.urgentCount);
      } catch {
        void refresh();
      }
    },
    [refresh]
  );

  const value = useMemo(
    () => ({
      recent,
      unreadCount,
      urgentCount,
      loading,
      connected,
      refresh,
      markRead,
      markAllRead,
      archive,
    }),
    [recent, unreadCount, urgentCount, loading, connected, refresh, markRead, markAllRead, archive]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}
