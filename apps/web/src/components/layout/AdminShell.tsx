"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  ArrowLeftRight,
  Landmark,
  Truck,
  Scale,
  Cpu,
  ScrollText,
  SlidersHorizontal,
  Shield,
  ArrowLeft,
  Menu,
  X,
  Activity,
  ChartColumn,
  WalletCards,
  LogOut,
  HelpCircle,
  Bell,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { VPAY_ROUTES } from "@/lib/routes";
import { truncateMiddle } from "@/lib/formatters";
import {
  hasPortalAccess,
  SessionProvider,
  useOptionalAccount,
  usePublicIdentity,
  WalletGate,
} from "@/components/live/session";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { NotificationProvider } from "@/components/features/notifications/NotificationProvider";
import { NotificationBellPopover } from "@/components/features/notifications/NotificationBellPopover";
import { cn } from "@/lib/utils";

export interface AdminShellProps {
  children: React.ReactNode;
  pageTitle?: string;
  pageSubtitle?: string;
  requireAuth?: boolean;
}

const ADMIN_SIDEBAR_ITEMS = [
  {
    label: "Tổng quan vận hành",
    href: VPAY_ROUTES.ADMIN_DASHBOARD,
    icon: LayoutDashboard,
    basePath: "/admin/dashboard",
  },
  {
    label: "Giao dịch hệ thống",
    href: VPAY_ROUTES.ADMIN_TRANSACTIONS,
    icon: ArrowLeftRight,
    basePath: "/admin/transactions",
  },
  {
    label: "Giao nhận",
    href: VPAY_ROUTES.ADMIN_SHIPPING,
    icon: Truck,
    basePath: "/admin/shipping",
  },
  {
    label: "Sổ cái Stellar",
    href: VPAY_ROUTES.ADMIN_STELLAR,
    icon: Cpu,
    basePath: "/admin/stellar",
  },
  {
    label: "Phân công hồ sơ",
    href: VPAY_ROUTES.ADMIN_ARBITRATION,
    icon: Scale,
    basePath: "/admin/arbitration",
  },
  {
    label: "Người dùng",
    href: VPAY_ROUTES.ADMIN_USERS,
    icon: Users,
    basePath: "/admin/users",
  },
  {
    label: "Ngoại lệ & đối soát",
    href: VPAY_ROUTES.ADMIN_RECONCILIATION,
    icon: Landmark,
    basePath: "/admin/reconciliation",
  },
  {
    label: "Chính sách",
    href: VPAY_ROUTES.ADMIN_POLICY,
    icon: SlidersHorizontal,
    basePath: "/admin/policy",
  },
  {
    label: "Nhật ký",
    href: VPAY_ROUTES.ADMIN_LOGS,
    icon: ScrollText,
    basePath: "/admin/logs",
  },
  {
    label: "Báo cáo",
    href: VPAY_ROUTES.ADMIN_REPORTS,
    icon: ChartColumn,
    basePath: "/admin/reports",
  },
  {
    label: "Hỗ trợ khách hàng",
    href: VPAY_ROUTES.ADMIN_SUPPORT,
    icon: HelpCircle,
    basePath: "/admin/support",
  },
  {
    label: "Thông báo & Gửi tin",
    href: VPAY_ROUTES.ADMIN_NOTIFICATIONS,
    icon: Bell,
    basePath: "/admin/notifications",
  },
];

export function AdminShell({
  children,
  pageTitle,
  pageSubtitle,
  requireAuth = true,
}: AdminShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [reauthBusy, setReauthBusy] = useState(false);
  const parentSession = useOptionalAccount();
  const localSession = usePublicIdentity(!parentSession);
  const session = parentSession ?? localSession;
  const user = session.user;

  const isNavActive = (item: (typeof ADMIN_SIDEBAR_ITEMS)[number]) => {
    if (!pathname) return false;
    return (
      pathname === item.basePath || pathname.startsWith(`${item.basePath}/`)
    );
  };

  const handleReauth = async () => {
    setReauthBusy(true);
    try {
      await session.connect();
    } finally {
      setReauthBusy(false);
    }
  };

  const renderMainContent = () => {
    if (!requireAuth) return children;
    if (user === undefined) {
      return session.error ? (
        <StateDisplay
          variant="error"
          description={session.error}
          onAction={() => void session.load()}
        />
      ) : (
        <StateDisplay variant="loading" />
      );
    }
    if (!user) {
      return (
        <WalletGate
          connect={session.connect}
          title="Đăng nhập ví Quản trị viên VPay"
        />
      );
    }
    if (!hasPortalAccess(user, "admin")) {
      return (
        <StateDisplay
          variant="forbidden"
          description="Ví hiện tại không có quyền Quản trị viên (VPAY_ADMIN_ADDRESS) hoặc tài khoản đang bị vô hiệu hóa."
        />
      );
    }
    return children;
  };

  return (
    <SessionProvider value={session}>
      <NotificationProvider enabled={Boolean(user && hasPortalAccess(user, "admin"))}>
      <div className="min-h-screen bg-surface text-vpay-ink">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-primary text-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 text-white hover:bg-white/10 lg:hidden"
              aria-label="Mở menu Quản trị"
            >
              {mobileOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>

            <Link
              href={VPAY_ROUTES.ADMIN_DASHBOARD}
              className="flex items-center gap-2.5"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-vpay-lime text-vpay-lime-ink">
                <Shield className="h-5 w-5" />
              </span>
              <div>
                <div className="flex items-center gap-2 text-sm font-bold leading-none">
                  VPay Admin Console
                  <Badge className="hidden border-vpay-emerald/40 bg-vpay-emerald/20 text-[10px] text-vpay-emerald-soft sm:inline-flex">
                    Quản trị vận hành
                  </Badge>
                </div>
                <div className="mt-1 hidden text-[11px] text-white/65 sm:block">
                  Giám sát ký quỹ USDC &amp; XLM, vận chuyển mô phỏng &amp; sổ cái Soroban
                </div>
              </div>
            </Link>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2.5 py-1 font-mono-tabular text-xs text-vpay-emerald-soft sm:inline-flex">
              <Activity className="h-3.5 w-3.5" />
              {user?.address ? truncateMiddle(user.address, 5, 4) : "Stellar Testnet"}
            </div>

            {user && hasPortalAccess(user, "admin") && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={reauthBusy}
                onClick={handleReauth}
                className="hidden border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white md:inline-flex"
              >
                <WalletCards className="h-4 w-4" />
                {reauthBusy ? "Đang ký..." : "Xác thực lại"}
              </Button>
            )}

            <NotificationBellPopover
              inboxHref={VPAY_ROUTES.ADMIN_NOTIFICATIONS}
              settingsHref={VPAY_ROUTES.APP_SETTINGS}
              darkSurface
            />

            <Button
              variant="outline"
              size="sm"
              asChild
              className="border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white"
            >
              <Link href={VPAY_ROUTES.APP_DASHBOARD}>
                <ArrowLeft className="h-4 w-4" />
                <span className="hidden sm:inline">App Người dùng</span>
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:px-8">
        <aside className="hidden w-64 shrink-0 flex-col gap-4 lg:flex">
          <div className="rounded-xl border border-border bg-surface-lowest p-3 shadow-card">
            <div className="mb-2 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
              Quản trị hệ thống
            </div>
            <nav className="space-y-1">
              {ADMIN_SIDEBAR_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item);
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-primary text-vpay-lime shadow-sm"
                        : "text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            {user && (
              <div className="mt-3 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => void session.disconnect()}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-vpay-danger transition-colors hover:bg-vpay-danger-soft/40"
                >
                  <LogOut className="h-4 w-4" />
                  Đăng xuất phiên quản trị
                </button>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border bg-surface-lowest px-3.5 py-3 text-[11px] text-vpay-muted">
            <div className="flex items-center justify-between font-semibold text-vpay-ink">
              <span>Powered by Stellar</span>
              <span className="h-2 w-2 rounded-full bg-vpay-emerald" />
            </div>
            <p className="mt-1 font-mono-tabular text-[10px]">
              Stellar Testnet • Thao tác quản trị yêu cầu phiên ≤10 phút
            </p>
          </div>
        </aside>

        {mobileOpen && (
          <div className="fixed inset-0 top-16 z-30 bg-vpay-charcoal/40 lg:hidden">
            <div className="flex h-full w-72 flex-col justify-between overflow-y-auto border-r border-border bg-surface-lowest p-4 shadow-elevated">
              <nav className="space-y-1">
                {ADMIN_SIDEBAR_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item);
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                        active
                          ? "bg-primary text-vpay-lime"
                          : "text-vpay-ink hover:bg-surface-low"
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>

              <div className="mt-4 border-t border-border pt-3 text-[11px] text-vpay-muted">
                <div className="font-semibold text-vpay-ink">
                  Powered by Stellar
                </div>
                <p className="mt-0.5">Admin Console • Stellar Testnet</p>
              </div>
            </div>
          </div>
        )}

        <main className="min-w-0 flex-1" key={user?.address ?? "guest"}>
          {(pageTitle || pageSubtitle) && (
            <div className="mb-6 flex flex-col gap-1 border-b border-border pb-4">
              {pageTitle && (
                <h1 className="text-2xl font-bold tracking-tight text-vpay-ink">
                  {pageTitle}
                </h1>
              )}
              {pageSubtitle && (
                <p className="text-sm text-vpay-muted">{pageSubtitle}</p>
              )}
            </div>
          )}
          {renderMainContent()}
        </main>
      </div>
    </div>
      </NotificationProvider>
    </SessionProvider>
  );
}
