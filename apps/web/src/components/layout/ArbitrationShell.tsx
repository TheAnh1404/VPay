"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Scale,
  ShieldCheck,
  Inbox,
  ArrowLeft,
  Gavel,
  LayoutDashboard,
  FolderKanban,
  History,
  Bell,
  Settings,
  Menu,
  X,
  WalletCards,
  LogOut,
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

interface ArbitrationShellProps {
  children: React.ReactNode;
  pageTitle?: string;
  pageSubtitle?: string;
  requireAuth?: boolean;
}

const ARBITRATION_SIDEBAR_ITEMS = [
  {
    label: "Tổng quan",
    href: VPAY_ROUTES.ARBITRATION_DASHBOARD,
    icon: LayoutDashboard,
    matchExact: true,
  },
  {
    label: "Hồ sơ được giao",
    href: VPAY_ROUTES.ARBITRATION_CASES,
    icon: FolderKanban,
  },
  {
    label: "Hàng đợi phân xử",
    href: VPAY_ROUTES.ARBITRATION_QUEUE,
    icon: Inbox,
  },
  {
    label: "Lịch sử phán quyết",
    href: VPAY_ROUTES.ARBITRATION_HISTORY,
    icon: History,
  },
  {
    label: "Thông báo",
    href: VPAY_ROUTES.ARBITRATION_NOTIFICATIONS,
    icon: Bell,
  },
  {
    label: "Cài đặt",
    href: VPAY_ROUTES.APP_SETTINGS,
    icon: Settings,
  },
];

export function ArbitrationShell({
  children,
  pageTitle,
  pageSubtitle,
  requireAuth = true,
}: ArbitrationShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [reauthBusy, setReauthBusy] = useState(false);
  const parentSession = useOptionalAccount();
  const localSession = usePublicIdentity(!parentSession);
  const session = parentSession ?? localSession;
  const user = session.user;

  const isNavActive = (href: string, matchExact?: boolean) => {
    if (!pathname) return false;
    if (matchExact) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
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
          title="Đăng nhập ví Trọng tài viên"
        />
      );
    }
    if (!hasPortalAccess(user, "resolver")) {
      return (
        <StateDisplay
          variant="forbidden"
          description="Ví hiện tại chưa được cấp quyền Người phân xử (resolver) hoặc là tài khoản Quản trị viên."
        />
      );
    }
    return children;
  };

  return (
    <SessionProvider value={session}>
      <NotificationProvider enabled={Boolean(user && hasPortalAccess(user, "resolver"))}>
      <div className="min-h-screen bg-surface text-vpay-ink">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-vpay-charcoal text-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 text-white hover:bg-white/10 lg:hidden"
              aria-label="Mở menu Trọng tài"
            >
              {mobileOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>

            <Link
              href={VPAY_ROUTES.ARBITRATION_CASES}
              className="flex items-center gap-2.5"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-vpay-lime text-vpay-lime-ink">
                <Scale className="h-5 w-5" />
              </span>
              <div>
                <div className="flex items-center gap-2 text-sm font-bold leading-none">
                  VPay Arbitration Portal
                  <Badge className="hidden border-vpay-emerald/40 bg-vpay-emerald/20 text-[10px] text-vpay-emerald-soft sm:inline-flex">
                    Hội đồng Trọng tài
                  </Badge>
                </div>
                <div className="mt-1 hidden text-[11px] text-white/65 sm:block">
                  Thẩm định bằng chứng SHA-256 & Ký quyết toán Soroban
                </div>
              </div>
            </Link>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2.5 py-1 font-mono-tabular text-xs text-white/85 sm:inline-flex">
              <Gavel className="h-3.5 w-3.5 text-vpay-lime" />
              {user?.address ? truncateMiddle(user.address, 5, 4) : "Stellar Testnet"}
            </div>

            {user && hasPortalAccess(user, "resolver") && (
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
              inboxHref={VPAY_ROUTES.ARBITRATION_NOTIFICATIONS}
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
                <span className="hidden sm:inline">Về App Người dùng</span>
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:px-8">
        <aside className="hidden w-64 shrink-0 flex-col gap-4 lg:flex">
          <div className="rounded-xl border border-border bg-surface-lowest p-3 shadow-card">
            <div className="mb-2 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
              Điều hành Trọng tài
            </div>
            <nav className="space-y-1">
              {ARBITRATION_SIDEBAR_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item.href, item.matchExact);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-vpay-charcoal text-vpay-lime shadow-sm"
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
                  Đăng xuất
                </button>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-vpay-emerald/25 bg-vpay-emerald/5 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-vpay-emerald-deep">
              <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
              Ký phán quyết Soroban
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-vpay-muted">
              Người phân xử được giao hồ sơ ký lệnh decide trực tiếp bằng ví
              Varial (yêu cầu xác thực phiên ≤10 phút).
            </p>
          </div>

          <div className="rounded-xl border border-border bg-surface-lowest px-3.5 py-3 text-[11px] text-vpay-muted">
            <div className="flex items-center justify-between font-semibold text-vpay-ink">
              <span>Powered by Stellar</span>
              <span className="h-2 w-2 rounded-full bg-vpay-emerald" />
            </div>
            <p className="mt-1 font-mono-tabular text-[10px]">
              Hội đồng Trọng tài • Stellar Testnet
            </p>
          </div>
        </aside>

        {mobileOpen && (
          <div className="fixed inset-0 top-16 z-30 bg-vpay-charcoal/40 lg:hidden">
            <div className="flex h-full w-72 flex-col justify-between overflow-y-auto border-r border-border bg-surface-lowest p-4 shadow-elevated">
              <nav className="space-y-1">
                {ARBITRATION_SIDEBAR_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item.href, item.matchExact);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                        active
                          ? "bg-vpay-charcoal text-vpay-lime"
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
                <p className="mt-0.5">Hội đồng Trọng tài • Stellar Testnet</p>
              </div>
            </div>
          </div>
        )}

        <main className="min-w-0 flex-1" key={user?.address ?? "guest"}>
          <div className="mb-6 flex flex-col justify-between gap-3 border-b border-border pb-4 sm:flex-row sm:items-center">
            <div>
              {pageTitle && (
                <h1 className="text-2xl font-bold tracking-tight text-vpay-ink">
                  {pageTitle}
                </h1>
              )}
              {pageSubtitle && (
                <p className="mt-1 text-sm text-vpay-muted">{pageSubtitle}</p>
              )}
            </div>
            <div className="inline-flex items-center gap-2 rounded-lg border border-vpay-emerald/25 bg-surface-lowest px-3 py-1.5 text-xs font-medium text-vpay-emerald-deep shadow-sm">
              <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
              Thực thi phán quyết trực tiếp trên Soroban Testnet
            </div>
          </div>

          {renderMainContent()}
        </main>
      </div>
    </div>
      </NotificationProvider>
    </SessionProvider>
  );
}
