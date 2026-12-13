"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ShieldCheck,
  LayoutDashboard,
  Plus,
  PlusCircle,
  ArrowLeftRight,
  Scale,
  AlertTriangle,
  Menu,
  X,
  CheckCircle2,
  Bell,
  Settings,
  HelpCircle,
  Landmark,
  Shield,
  User,
  Users,
  LogOut,
  WalletCards,
  Loader2,
  Store,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { truncateMiddle } from "@/lib/formatters";
import { errorMessage } from "@/lib/errors";
import { VPAY_ROUTES } from "@/lib/routes";
import {
  hasPortalAccess,
  SessionProvider,
  useOptionalAccount,
  usePublicIdentity,
  UserSignInGate,
} from "@/components/live/session";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import {
  NotificationProvider,
  useOptionalNotifications,
} from "@/components/features/notifications/NotificationProvider";
import { NotificationBellPopover } from "@/components/features/notifications/NotificationBellPopover";
import { MobileDrawer } from "@/components/layout/MobileDrawer";
import type { UserRole } from "@/types/vpay";
import { cn } from "@/lib/utils";

function SidebarUnreadBadge({ active }: { active: boolean }) {
  const ctx = useOptionalNotifications();
  const count = ctx?.unreadCount ?? 0;
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        "ml-auto rounded-full px-1.5 py-0.5 font-mono-tabular text-[11px] font-bold leading-none",
        active
          ? "bg-vpay-lime text-vpay-lime-ink"
          : "bg-vpay-emerald/15 text-vpay-emerald"
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

interface SidebarNavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  matchExact?: boolean;
  matchPrefixes?: string[];
  excludePrefixes?: string[];
}

interface SidebarNavGroup {
  groupLabel: string;
  items: SidebarNavItem[];
}

const SIDEBAR_NAV_GROUPS: SidebarNavGroup[] = [
  {
    groupLabel: "Giao dịch",
    items: [
      {
        label: "Tổng quan",
        href: VPAY_ROUTES.APP_DASHBOARD,
        icon: LayoutDashboard,
        matchExact: true,
        matchPrefixes: ["/app/dashboard"],
      },
      {
        label: "Giao dịch",
        href: VPAY_ROUTES.APP_TRANSACTIONS(),
        icon: ArrowLeftRight,
        matchPrefixes: ["/app/transactions"],
        excludePrefixes: ["/app/transactions/new"],
      },
      {
        label: "Tạo giao dịch",
        href: VPAY_ROUTES.APP_TX_NEW,
        icon: PlusCircle,
        matchPrefixes: ["/app/transactions/new", "/app/seller/transactions/new"],
      },
      {
        label: "Đơn bán & Báo cáo",
        href: VPAY_ROUTES.APP_SELLER_ORDERS,
        icon: Store,
        matchPrefixes: ["/app/seller"],
        excludePrefixes: ["/app/seller/transactions/new"],
      },
    ],
  },
  {
    groupLabel: "Tài chính",
    items: [
      {
        label: "Ví & biên nhận",
        href: VPAY_ROUTES.APP_FINANCE,
        icon: Landmark,
        matchPrefixes: ["/app/finance"],
      },
    ],
  },
  {
    groupLabel: "Giải quyết",
    items: [
      {
        label: "Khiếu nại",
        href: VPAY_ROUTES.APP_DISPUTES,
        icon: AlertTriangle,
        matchPrefixes: ["/app/disputes"],
        excludePrefixes: ["/app/disputes/feed"],
      },
      {
        label: "Hội đồng",
        href: VPAY_ROUTES.APP_JURY,
        icon: Users,
        matchPrefixes: ["/app/jury", "/app/disputes/feed"],
      },
    ],
  },
  {
    groupLabel: "Tài khoản",
    items: [
      {
        label: "Thông báo",
        href: VPAY_ROUTES.APP_NOTIFICATIONS,
        icon: Bell,
        matchPrefixes: ["/app/notifications"],
      },
      {
        label: "Tài khoản & bảo mật",
        href: VPAY_ROUTES.APP_SETTINGS,
        icon: Settings,
        matchPrefixes: ["/app/settings", "/app/security"],
      },
      {
        label: "Trợ giúp",
        href: VPAY_ROUTES.APP_SUPPORT,
        icon: HelpCircle,
        matchPrefixes: ["/app/support"],
      },
    ],
  },
];

const MOBILE_BOTTOM_NAV_ITEMS: Array<SidebarNavItem & { prominent?: boolean }> = [
  {
    label: "Tổng quan",
    href: VPAY_ROUTES.APP_DASHBOARD,
    icon: LayoutDashboard,
    matchExact: true,
    matchPrefixes: ["/app/dashboard"],
  },
  {
    label: "Giao dịch",
    href: VPAY_ROUTES.APP_TRANSACTIONS(),
    icon: ArrowLeftRight,
    matchPrefixes: ["/app/transactions", "/app/seller"],
    excludePrefixes: ["/app/transactions/new", "/app/seller/transactions/new"],
  },
  {
    label: "Tạo",
    href: VPAY_ROUTES.APP_TX_NEW,
    icon: Plus,
    prominent: true,
    matchPrefixes: ["/app/transactions/new", "/app/seller/transactions/new"],
  },
  {
    label: "Khiếu nại",
    href: VPAY_ROUTES.APP_DISPUTES,
    icon: AlertTriangle,
    matchPrefixes: ["/app/disputes"],
    excludePrefixes: ["/app/disputes/feed"],
  },
  {
    label: "Tài khoản",
    href: VPAY_ROUTES.APP_SETTINGS,
    icon: User,
    matchPrefixes: ["/app/settings", "/app/security", "/app/notifications"],
  },
];

function RoleQueryBridge({
  onRoleQueryChange,
}: {
  onRoleQueryChange: (roleParam: string | null) => void;
}) {
  const searchParams = useSearchParams();
  const roleParam = searchParams.get("role");

  useEffect(() => {
    onRoleQueryChange(roleParam);
  }, [roleParam, onRoleQueryChange]);

  return null;
}

interface AppShellProps {
  children: React.ReactNode;
  defaultRole?: UserRole;
  pageTitle?: string;
  pageSubtitle?: string;
  requireAuth?: boolean;
}

export function AppShell({
  children,
  defaultRole = "BUYER",
  pageTitle,
  pageSubtitle,
  requireAuth = true,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const parentSession = useOptionalAccount();
  const localSession = usePublicIdentity(!parentSession);
  const session = parentSession ?? localSession;
  const user = session.user;

  const [roleQueryParam, setRoleQueryParam] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [connectingWallet, setConnectingWallet] = useState(false);
  const [walletNotice, setWalletNotice] = useState("");
  const [sessionError, setSessionError] = useState("");
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.style.setProperty("--vpay-toast-bottom", "5rem");
    return () => {
      document.documentElement.style.removeProperty("--vpay-toast-bottom");
    };
  }, []);

  const derivedRole: UserRole = useMemo(() => {
    if (pathname?.startsWith("/arbitration")) return "ARBITRATOR";
    if (pathname?.startsWith("/app/seller")) return "SELLER";
    if (pathname === VPAY_ROUTES.APP_TX_NEW) return "SELLER";
    if (pathname?.startsWith("/app/transactions")) {
      const upper = roleQueryParam?.toUpperCase();
      if (upper === "SELLER" || upper === "BUYER") return upper;
    }
    return defaultRole;
  }, [defaultRole, pathname, roleQueryParam]);

  const isNavActive = (item: SidebarNavItem) => {
    if (!pathname) return false;
    if (
      item.excludePrefixes?.some(
        (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
      )
    ) {
      return false;
    }
    if (item.matchExact) return pathname === item.href;
    if (item.matchPrefixes) {
      return item.matchPrefixes.some(
        (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
      );
    }
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };

  const handleSignOut = async () => {
    setSessionError("");
    setSigningOut(true);
    try {
      await session.disconnect();
      setMobileOpen(false);
    } catch (err) {
      setSessionError(errorMessage(err, "Không thể đăng xuất."));
    } finally {
      setSigningOut(false);
    }
  };

  const handleRoleChange = useCallback(
    (nextRole: UserRole) => {
      if (nextRole === derivedRole) return;
      if (nextRole === "SELLER") {
        router.push(VPAY_ROUTES.APP_SELLER_ORDERS);
      } else if (nextRole === "ARBITRATOR") {
        router.push(VPAY_ROUTES.ARBITRATION_DASHBOARD);
      } else {
        router.push(VPAY_ROUTES.APP_DASHBOARD);
      }
    },
    [derivedRole, router]
  );

  const handleConnectWallet = async () => {
    setSessionError("");
    setWalletNotice("");
    setConnectingWallet(true);
    try {
      const prevWallets = user?.wallets ?? (user?.address ? [user.address] : []);
      const address = await session.connect();
      if (user?.email && prevWallets.includes(address)) {
        setWalletNotice(
          `Ví ${truncateMiddle(address, 6, 4)} đã được liên kết. Đổi sang ví khác trong Varial nếu bạn muốn thêm ví mới.`
        );
      } else {
        setWalletNotice(`Đã kết nối ví ${truncateMiddle(address, 6, 4)}.`);
      }
    } catch (err) {
      setSessionError(errorMessage(err, "Không thể kết nối ví Varial."));
    } finally {
      setConnectingWallet(false);
    }
  };

  const canResolve = hasPortalAccess(user, "resolver");
  const isAdmin = hasPortalAccess(user, "admin");
  const roleTabItems = useMemo(
    () =>
      [
        { value: "BUYER" as const, label: "Người mua" },
        { value: "SELLER" as const, label: "Người bán" },
        ...(canResolve
          ? [{ value: "ARBITRATOR" as const, label: "Trọng tài" }]
          : []),
      ],
    [canResolve]
  );

  const linkedWallets = user?.wallets?.length
    ? user.wallets
    : user?.address
      ? [user.address]
      : [];
  const primaryWallet = user?.address ?? linkedWallets[0] ?? null;
  const initials = user?.name
    ? user.name.slice(0, 2).toUpperCase()
    : user?.address
      ? user.address.slice(0, 2).toUpperCase()
      : "VP";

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
      return <UserSignInGate session={session} />;
    }
    return children;
  };

  const renderGroupedNav = (onNavigate?: () => void) => (
    <nav aria-label="Điều hướng ứng dụng" className="space-y-4">
      {SIDEBAR_NAV_GROUPS.map((group) => (
        <div key={group.groupLabel}>
          <div className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
            {group.groupLabel}
          </div>
          <div className="space-y-1">
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-9 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-primary text-white shadow-sm"
                      : "text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                  {item.href === VPAY_ROUTES.APP_NOTIFICATIONS && (
                    <SidebarUnreadBadge active={active} />
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  const renderStaffPortalLinks = (onNavigate?: () => void) => {
    if (!canResolve && !isAdmin) return null;
    return (
      <div className="mt-4 space-y-1.5 border-t border-border pt-3">
        <div className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
          Cổng chuyên trách
        </div>
        {canResolve && (
          <Link
            href={VPAY_ROUTES.ARBITRATION_DASHBOARD}
            onClick={onNavigate}
            className="flex min-h-9 items-center justify-between rounded-lg bg-surface-low px-3 py-2 text-xs font-semibold text-vpay-ink transition-colors hover:bg-surface-container"
          >
            <span className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-vpay-emerald" />
              Cổng Trọng tài viên
            </span>
          </Link>
        )}
        {isAdmin && (
          <Link
            href={VPAY_ROUTES.ADMIN_DASHBOARD}
            onClick={onNavigate}
            className="flex min-h-9 items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-vpay-muted transition-colors hover:bg-surface-low hover:text-vpay-ink"
          >
            <span className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-vpay-ink" />
              Cổng Quản trị vận hành
            </span>
          </Link>
        )}
      </div>
    );
  };

  return (
    <SessionProvider value={session}>
      <NotificationProvider enabled={Boolean(user)}>
        <Suspense fallback={null}>
          <RoleQueryBridge onRoleQueryChange={setRoleQueryParam} />
        </Suspense>

        <div className="min-h-screen bg-surface pb-24 text-vpay-ink lg:pb-0">
          <header className="sticky top-0 z-40 border-b border-border bg-surface-lowest/95 backdrop-blur-md">
            <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
              <div className="flex items-center gap-3">
                <button
                  ref={menuButtonRef}
                  type="button"
                  onClick={() => setMobileOpen((prev) => !prev)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-vpay-ink hover:bg-surface-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
                  aria-label={mobileOpen ? "Đóng menu điều hướng" : "Mở menu điều hướng"}
                  aria-expanded={mobileOpen}
                  aria-controls="app-mobile-drawer"
                >
                  {mobileOpen ? (
                    <X className="h-5 w-5" />
                  ) : (
                    <Menu className="h-5 w-5" />
                  )}
                </button>

                <Link href={VPAY_ROUTES.APP_DASHBOARD} className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-vpay-lime">
                    <ShieldCheck className="h-5 w-5" />
                  </span>
                  <div className="hidden sm:block">
                    <div className="text-sm font-bold leading-none text-vpay-ink">
                      VPay Workspace
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-vpay-emerald">
                      Ký quỹ USDC &amp; VND • Stellar
                    </div>
                  </div>
                </Link>
              </div>

              <div className="hidden md:flex">
                <SegmentedTabs
                  value={derivedRole}
                  onValueChange={handleRoleChange}
                  items={roleTabItems}
                  ariaLabel="Chuyển vai trò làm việc"
                  size="sm"
                />
              </div>

              <div className="flex items-center gap-2">
                {user &&
                  (primaryWallet ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleConnectWallet()}
                      disabled={connectingWallet}
                      title={
                        user.email
                          ? "Kết nối hoặc liên kết thêm ví Varial"
                          : "Xác thực lại hoặc đổi ví Varial"
                      }
                      className="hidden min-h-9 sm:inline-flex"
                    >
                      {connectingWallet ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <WalletCards className="h-3.5 w-3.5 text-vpay-emerald" />
                      )}
                      <span className="font-mono-tabular text-xs">
                        {truncateMiddle(primaryWallet, 4, 4)}
                        {linkedWallets.length > 1 ? ` (+${linkedWallets.length - 1})` : ""}
                      </span>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="accent"
                      size="sm"
                      onClick={() => void handleConnectWallet()}
                      disabled={connectingWallet}
                      className="min-h-9"
                    >
                      {connectingWallet ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <WalletCards className="h-3.5 w-3.5" />
                      )}
                      <span>{connectingWallet ? "Đang kết nối…" : "Kết nối ví"}</span>
                    </Button>
                  ))}

                <NotificationBellPopover
                  inboxHref={VPAY_ROUTES.APP_NOTIFICATIONS}
                  settingsHref={`${VPAY_ROUTES.APP_SETTINGS}#notifications`}
                />

                {user && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleSignOut()}
                    disabled={signingOut}
                    aria-label="Đăng xuất"
                    className="hidden min-h-9 sm:inline-flex"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Đăng xuất</span>
                  </Button>
                )}

                <Link
                  href={VPAY_ROUTES.APP_SETTINGS}
                  aria-label="Cài đặt tài khoản"
                  title={user?.name ?? "Tài khoản"}
                >
                  <Avatar className="h-9 w-9 transition-opacity hover:opacity-85">
                    <AvatarFallback>{initials}</AvatarFallback>
                  </Avatar>
                </Link>
              </div>
            </div>
          </header>

          <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:px-8">
            <aside className="hidden w-64 shrink-0 flex-col gap-4 lg:flex">
              <div className="rounded-xl border border-border bg-surface-lowest p-3 shadow-card">
                {renderGroupedNav()}
                {renderStaffPortalLinks()}
              </div>

              <div
                className={cn(
                  "rounded-xl border p-4",
                  user && linkedWallets.length === 0
                    ? "border-amber-500/30 bg-amber-50/70"
                    : "border-vpay-emerald/20 bg-vpay-emerald/5"
                )}
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-vpay-emerald-deep">
                  {user && linkedWallets.length === 0 ? (
                    <WalletCards className="h-4 w-4 text-amber-700" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                  )}
                  {user ? user.name : "Ví Varial"}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-vpay-muted">
                  {user
                    ? user.disabled
                      ? "Tài khoản đang bị hạn chế thao tác mới."
                      : linkedWallets.length > 0
                        ? `Đã xác minh ${linkedWallets.length} ví trên Stellar Testnet.`
                        : "Chưa liên kết ví Stellar. Kết nối Varial để tạo giao dịch và ký quỹ USDC."
                    : "Kết nối ví Varial để tạo giao dịch và ký xác nhận."}
                </p>
                {user && !user.disabled && (
                  <Button
                    type="button"
                    variant={linkedWallets.length === 0 ? "accent" : "outline"}
                    size="sm"
                    className="mt-3 min-h-9 w-full"
                    disabled={connectingWallet}
                    onClick={() => void handleConnectWallet()}
                  >
                    {connectingWallet ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <WalletCards className="h-3.5 w-3.5" />
                    )}
                    {connectingWallet
                      ? "Đang kết nối…"
                      : linkedWallets.length === 0
                        ? "Kết nối ví Varial"
                        : user.email
                          ? "Liên kết thêm ví"
                          : "Đổi / xác thực ví"}
                  </Button>
                )}
                {sessionError && (
                  <p className="mt-2 text-xs leading-snug text-vpay-danger">
                    {sessionError}
                  </p>
                )}
                {!sessionError && walletNotice && (
                  <p className="mt-2 text-xs leading-snug text-vpay-emerald-deep">
                    {walletNotice}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-border bg-surface-lowest px-3.5 py-3 text-xs text-vpay-muted">
                <div className="flex items-center justify-between font-semibold text-vpay-ink">
                  <span>Powered by Stellar</span>
                  <span className="h-2 w-2 rounded-full bg-vpay-emerald" />
                </div>
                <p className="mt-1 font-mono-tabular text-[11px]">
                  Stellar Testnet • USDC Escrow
                </p>
              </div>
            </aside>

            <MobileDrawer
              open={mobileOpen}
              onClose={() => setMobileOpen(false)}
              triggerRef={menuButtonRef}
              id="app-mobile-drawer"
              ariaLabel="Menu điều hướng VPay"
              title="Điều hướng VPay"
            >
              <div>
                <div className="mb-4">
                  <SegmentedTabs
                    value={derivedRole}
                    onValueChange={(nextRole) => {
                      setMobileOpen(false);
                      handleRoleChange(nextRole);
                    }}
                    items={roleTabItems}
                    ariaLabel="Chuyển vai trò làm việc"
                    size="sm"
                    className="w-full"
                  />
                </div>
                {renderGroupedNav(() => setMobileOpen(false))}
                {renderStaffPortalLinks(() => setMobileOpen(false))}
              </div>

              <div className="mt-4 space-y-2.5 border-t border-border pt-3 text-xs text-vpay-muted">
                {user && !user.disabled && (
                  <Button
                    type="button"
                    variant={linkedWallets.length === 0 ? "accent" : "outline"}
                    size="sm"
                    className="min-h-9 w-full"
                    disabled={connectingWallet}
                    onClick={() => {
                      setMobileOpen(false);
                      void handleConnectWallet();
                    }}
                  >
                    <WalletCards className="h-3.5 w-3.5" />
                    {linkedWallets.length === 0
                      ? "Kết nối ví Varial"
                      : user.email
                        ? "Liên kết thêm ví"
                        : "Đổi / xác thực ví"}
                  </Button>
                )}

                {user && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={signingOut}
                    onClick={() => void handleSignOut()}
                    className="min-h-9 w-full justify-start text-vpay-danger hover:bg-vpay-danger-soft/40 hover:text-vpay-danger"
                  >
                    {signingOut ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <LogOut className="h-4 w-4" />
                    )}
                    {signingOut ? "Đang đăng xuất…" : "Đăng xuất"}
                  </Button>
                )}

                <div>
                  <div className="font-semibold text-vpay-ink">Powered by Stellar</div>
                  <p className="mt-0.5 text-[11px]">Stellar Testnet • USDC Escrow</p>
                </div>
              </div>
            </MobileDrawer>

            <main className="min-w-0 flex-1" key={user?.email ?? user?.address ?? "guest"}>
              {sessionError && (
                <Alert variant="destructive" className="mb-4">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="text-xs">{sessionError}</AlertDescription>
                </Alert>
              )}
              {walletNotice && (
                <Alert className="mb-4 border-vpay-emerald/30 bg-vpay-emerald/5">
                  <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                  <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
                    {walletNotice}
                  </AlertDescription>
                </Alert>
              )}
              {(pageTitle || pageSubtitle) && (
                <div className="mb-6 flex flex-col gap-1">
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

          <nav
            aria-label="Điều hướng nhanh di động"
            className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface-lowest/95 backdrop-blur-md lg:hidden"
          >
            <div className="mx-auto grid max-w-lg grid-cols-5 items-end">
              {MOBILE_BOTTOM_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item);

                if (item.prominent) {
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className="flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 px-1 pb-1.5 pt-1 text-[11px] font-semibold text-vpay-ink"
                    >
                      <span
                        className={cn(
                          "-mt-4 flex h-11 w-11 items-center justify-center rounded-full bg-vpay-lime text-vpay-lime-ink shadow-elevated ring-4 ring-surface-lowest transition-transform active:scale-95",
                          active && "ring-vpay-emerald/30"
                        )}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="max-w-full truncate">{item.label}</span>
                    </Link>
                  );
                }

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors",
                      active ? "font-semibold text-vpay-ink" : "text-vpay-muted"
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-7 w-10 items-center justify-center rounded-full transition-colors",
                        active && "bg-vpay-lime text-vpay-lime-ink"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="max-w-full truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        </div>
      </NotificationProvider>
    </SessionProvider>
  );
}
