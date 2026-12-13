"use client";

import React, { useEffect, useRef, useState } from "react";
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
  LogOut,
  HelpCircle,
  Bell,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { VPAY_ROUTES } from "@/lib/routes";
import { errorMessage } from "@/lib/errors";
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
import { MobileDrawer } from "@/components/layout/MobileDrawer";
import {
  clearStaffReauthTimestamp,
  readStaffReauthTimestamp,
  SessionFreshnessBadge,
  writeStaffReauthTimestamp,
} from "@/components/layout/SessionFreshnessBadge";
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
    matchPaths: ["/admin", "/admin/dashboard"],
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
  const { pushToast } = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [reauthBusy, setReauthBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [shellError, setShellError] = useState("");
  const [lastVerifiedAt, setLastVerifiedAt] = useState(() => Date.now());
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  const parentSession = useOptionalAccount();
  const localSession = usePublicIdentity(!parentSession);
  const session = parentSession ?? localSession;
  const user = session.user;

  useEffect(() => {
    if (!user?.address) return;
    setLastVerifiedAt(readStaffReauthTimestamp(user.address));
  }, [user?.address]);

  const isNavActive = (item: (typeof ADMIN_SIDEBAR_ITEMS)[number]) => {
    if (!pathname) return false;
    if ("matchPaths" in item && item.matchPaths) {
      return item.matchPaths.some(
        (p) => pathname === p || (p !== "/admin" && pathname.startsWith(`${p}/`))
      );
    }
    return (
      pathname === item.basePath || pathname.startsWith(`${item.basePath}/`)
    );
  };

  const handleReauth = () => {
    setShellError("");
    setReauthBusy(true);
    session
      .connect()
      .then((address) => {
        const now = Date.now();
        writeStaffReauthTimestamp(address, now);
        setLastVerifiedAt(now);
        pushToast({
          tone: "emerald",
          title: "Đã làm mới phiên quản trị",
          description: "Cửa sổ xác thực đặc quyền 10 phút đã được gia hạn.",
        });
      })
      .catch((err: unknown) => {
        const msg = errorMessage(err, "Xác thực lại ví thất bại. Vui lòng thử lại.");
        setShellError(msg);
        pushToast({
          tone: "destructive",
          title: "Không thể xác thực lại",
          description: msg,
        });
      })
      .finally(() => {
        setReauthBusy(false);
      });
  };

  const handleSignOut = () => {
    setShellError("");
    setSigningOut(true);
    clearStaffReauthTimestamp(user?.address);
    session
      .disconnect()
      .then(() => {
        setMobileOpen(false);
      })
      .catch((err: unknown) => {
        const msg = errorMessage(err, "Không thể đăng xuất phiên quản trị.");
        setShellError(msg);
        pushToast({
          tone: "destructive",
          title: "Đăng xuất thất bại",
          description: msg,
        });
      })
      .finally(() => {
        setSigningOut(false);
      });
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

  const hasAdminAccess = Boolean(user && hasPortalAccess(user, "admin"));

  return (
    <SessionProvider value={session}>
      <NotificationProvider enabled={hasAdminAccess}>
        <div className="min-h-screen bg-surface text-vpay-ink">
          <header className="sticky top-0 z-40 border-b border-white/10 bg-primary text-white">
            <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
              <div className="flex items-center gap-3">
                <button
                  ref={menuButtonRef}
                  type="button"
                  onClick={() => setMobileOpen((prev) => !prev)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vpay-lime lg:hidden"
                  aria-label={mobileOpen ? "Đóng menu Quản trị" : "Mở menu Quản trị"}
                  aria-expanded={mobileOpen}
                  aria-controls="admin-mobile-drawer"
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
                      Giám sát ký quỹ USDC, giao nhận &amp; sổ cái Soroban
                    </div>
                  </div>
                </Link>
              </div>

              <div className="flex items-center gap-2">
                <div className="hidden items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2.5 py-1 font-mono-tabular text-xs text-vpay-emerald-soft xl:inline-flex">
                  <Activity className="h-3.5 w-3.5" />
                  {user?.address ? truncateMiddle(user.address, 5, 4) : "Stellar Testnet"}
                </div>

                {hasAdminAccess && (
                  <SessionFreshnessBadge
                    lastVerifiedAt={lastVerifiedAt}
                    reauthBusy={reauthBusy}
                    onReauth={handleReauth}
                    variant="header"
                  />
                )}

                <NotificationBellPopover
                  inboxHref={VPAY_ROUTES.ADMIN_NOTIFICATIONS}
                  settingsHref={VPAY_ROUTES.ADMIN_NOTIFICATIONS}
                  darkSurface
                />

                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="min-h-9 border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white"
                >
                  <Link href={VPAY_ROUTES.APP_DASHBOARD} aria-label="App Người dùng">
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
                <nav aria-label="Điều hướng Quản trị" className="space-y-1">
                  {ADMIN_SIDEBAR_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = isNavActive(item);
                    return (
                      <Link
                        key={item.label}
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex min-h-9 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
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
                      disabled={signingOut}
                      onClick={handleSignOut}
                      className="flex min-h-9 w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-vpay-danger transition-colors hover:bg-vpay-danger-soft/40 disabled:opacity-50"
                    >
                      {signingOut ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <LogOut className="h-4 w-4" />
                      )}
                      {signingOut ? "Đang đăng xuất…" : "Đăng xuất phiên quản trị"}
                    </button>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border bg-surface-lowest px-3.5 py-3 text-xs text-vpay-muted">
                <div className="flex items-center justify-between font-semibold text-vpay-ink">
                  <span>Powered by Stellar</span>
                  <span className="h-2 w-2 rounded-full bg-vpay-emerald" />
                </div>
                <p className="mt-1 font-mono-tabular text-[11px]">
                  Stellar Testnet • Phiên đặc quyền ≤ 10 phút
                </p>
              </div>
            </aside>

            <MobileDrawer
              open={mobileOpen}
              onClose={() => setMobileOpen(false)}
              triggerRef={menuButtonRef}
              id="admin-mobile-drawer"
              ariaLabel="Menu Quản trị hệ thống"
              title="Quản trị hệ thống"
            >
              <nav aria-label="Điều hướng Quản trị di động" className="space-y-1">
                {ADMIN_SIDEBAR_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item);
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-9 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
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

              <div className="mt-4 space-y-3 border-t border-border pt-3 text-xs text-vpay-muted">
                {hasAdminAccess && (
                  <SessionFreshnessBadge
                    lastVerifiedAt={lastVerifiedAt}
                    reauthBusy={reauthBusy}
                    onReauth={handleReauth}
                    variant="drawer"
                  />
                )}

                {shellError && (
                  <p className="rounded-lg border border-vpay-danger/30 bg-vpay-danger-soft/40 px-2.5 py-2 text-xs text-vpay-danger">
                    {shellError}
                  </p>
                )}

                {user && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={signingOut}
                    onClick={handleSignOut}
                    className="min-h-9 w-full justify-start text-vpay-danger hover:bg-vpay-danger-soft/40 hover:text-vpay-danger"
                  >
                    {signingOut ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <LogOut className="h-4 w-4" />
                    )}
                    {signingOut ? "Đang đăng xuất…" : "Đăng xuất phiên quản trị"}
                  </Button>
                )}

                <div>
                  <div className="font-semibold text-vpay-ink">Powered by Stellar</div>
                  <p className="mt-0.5 text-[11px]">Admin Console • Stellar Testnet</p>
                </div>
              </div>
            </MobileDrawer>

            <main className="min-w-0 flex-1" key={user?.address ?? "guest"}>
              {shellError && (
                <Alert variant="destructive" className="mb-4">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="text-xs">{shellError}</AlertDescription>
                </Alert>
              )}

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
