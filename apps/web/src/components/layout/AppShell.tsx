"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ShieldCheck,
  LayoutDashboard,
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
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import {
  hasPortalAccess,
  SessionProvider,
  useOptionalAccount,
  usePublicIdentity,
  UserSignInGate,
} from "@/components/live/session";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { NotificationProvider, useOptionalNotifications } from "@/components/features/notifications/NotificationProvider";
import { NotificationBellPopover } from "@/components/features/notifications/NotificationBellPopover";
import type { UserRole } from "@/types/vpay";
import { cn } from "@/lib/utils";

function SidebarUnreadBadge({ active }: { active: boolean }) {
  const ctx = useOptionalNotifications();
  const count = ctx?.unreadCount ?? 0;
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        "ml-auto rounded-full px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold leading-none",
        active
          ? "bg-vpay-lime text-vpay-lime-ink"
          : "bg-vpay-emerald/15 text-vpay-emerald"
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

interface AppShellProps {
  children: React.ReactNode;
  defaultRole?: UserRole;
  pageTitle?: string;
  pageSubtitle?: string;
  requireAuth?: boolean;
}

const SIDEBAR_NAV_ITEMS = [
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
    matchPrefixes: ["/app/transactions", "/app/seller/transactions"],
    excludePrefixes: ["/app/transactions/new", "/app/seller/transactions/new"],
  },
  {
    label: "Tạo giao dịch",
    href: VPAY_ROUTES.APP_TX_NEW,
    icon: PlusCircle,
    matchPrefixes: ["/app/transactions/new", "/app/seller/transactions/new"],
  },
  {
    label: "Ví và biên nhận",
    href: VPAY_ROUTES.APP_FINANCE,
    icon: Landmark,
    matchPrefixes: ["/app/finance"],
  },
  {
    label: "Khiếu nại",
    href: VPAY_ROUTES.APP_DISPUTES,
    icon: AlertTriangle,
    matchPrefixes: ["/app/disputes"],
    excludePrefixes: ["/app/disputes/feed"],
  },
  {
    label: "Hội đồng Cộng đồng",
    href: VPAY_ROUTES.APP_JURY,
    icon: Users,
    matchPrefixes: ["/app/jury", "/app/disputes/feed"],
  },
  {
    label: "Thông báo",
    href: VPAY_ROUTES.APP_NOTIFICATIONS,
    icon: Bell,
    matchPrefixes: ["/app/notifications"],
  },
  {
    label: "Tài khoản",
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
];

const MOBILE_BOTTOM_NAV_ITEMS = [
  {
    label: "Tổng quan",
    href: VPAY_ROUTES.APP_DASHBOARD,
    icon: LayoutDashboard,
    matchPrefixes: ["/app/dashboard"],
  },
  {
    label: "Giao dịch",
    href: VPAY_ROUTES.APP_TRANSACTIONS(),
    icon: ArrowLeftRight,
    matchPrefixes: ["/app/transactions", "/app/seller/transactions"],
    excludePrefixes: ["/app/transactions/new", "/app/seller/transactions/new"],
  },
  {
    label: "Tạo đơn",
    href: VPAY_ROUTES.APP_TX_NEW,
    icon: PlusCircle,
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
    label: "Hội đồng Cộng đồng",
    href: VPAY_ROUTES.APP_JURY,
    icon: Users,
    matchPrefixes: ["/app/jury", "/app/disputes/feed"],
  },
  {
    label: "Tài khoản",
    href: VPAY_ROUTES.APP_SETTINGS,
    icon: User,
    matchPrefixes: ["/app/settings", "/app/security", "/app/notifications"],
  },
];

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

  const [role, setRole] = useState<UserRole>(defaultRole);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [connectingWallet, setConnectingWallet] = useState(false);
  const [walletNotice, setWalletNotice] = useState("");
  const [sessionError, setSessionError] = useState("");

  const isNavActive = (item: {
    href: string;
    matchExact?: boolean;
    matchPrefixes?: string[];
    excludePrefixes?: string[];
  }) => {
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
    } catch (err) {
      setSessionError(
        err instanceof Error ? err.message : "Không thể đăng xuất"
      );
    } finally {
      setSigningOut(false);
    }
  };

  const handleRoleChange = (nextRole: UserRole) => {
    setRole(nextRole);
    if (nextRole === "SELLER") {
      router.push(VPAY_ROUTES.APP_SELLER_ORDERS);
    } else if (nextRole === "ARBITRATOR") {
      router.push(VPAY_ROUTES.ARBITRATION_CASES);
    } else {
      router.push(VPAY_ROUTES.APP_DASHBOARD);
    }
  };

  const handleConnectWallet = async () => {
    setSessionError("");
    setWalletNotice("");
    setConnectingWallet(true);
    try {
      const prevWallets = user?.wallets ?? (user?.address ? [user.address] : []);
      const address = await session.connect();
      if (user?.email && prevWallets.includes(address)) {
        setWalletNotice(
          `Ví ${truncateMiddle(address, 6, 4)} đã được liên kết. Đổi sang tài khoản khác trong Varial nếu bạn muốn thêm ví mới.`
        );
      } else {
        setWalletNotice(`Đã kết nối ví ${truncateMiddle(address, 6, 4)}.`);
      }
    } catch (err) {
      setSessionError(
        err instanceof Error ? err.message : "Không thể kết nối ví Varial."
      );
    } finally {
      setConnectingWallet(false);
    }
  };

  const canResolve = hasPortalAccess(user, "resolver");
  const isAdmin = hasPortalAccess(user, "admin");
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

  return (
    <SessionProvider value={session}>
      <NotificationProvider enabled={Boolean(user)}>
      <div className="min-h-screen bg-surface pb-20 text-vpay-ink lg:pb-0">
      <header className="sticky top-0 z-40 border-b border-border bg-surface-lowest/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-vpay-ink hover:bg-surface-low lg:hidden"
              aria-label="Mở menu điều hướng"
            >
              {mobileOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>

            <Link href={VPAY_ROUTES.HOME} className="flex items-center gap-2.5">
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

          <div className="hidden items-center gap-1 rounded-lg border border-border bg-surface-low p-1 md:flex">
            {(
              [
                { value: "BUYER", label: "Người mua", show: true },
                { value: "SELLER", label: "Người bán", show: true },
                {
                  value: "ARBITRATOR",
                  label: "Trọng tài",
                  show: canResolve,
                },
              ] as const
            )
              .filter((item) => item.show)
              .map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => handleRoleChange(item.value)}
                  className={cn(
                    "rounded-md px-3 py-1 text-xs font-semibold transition-all",
                    role === item.value
                      ? "bg-primary text-white shadow-sm"
                      : "text-vpay-muted hover:text-vpay-ink"
                  )}
                >
                  {item.label}
                </button>
              ))}
          </div>

          <div className="flex items-center gap-2">
            {user && (
              primaryWallet ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleConnectWallet()}
                  disabled={connectingWallet}
                  title={
                    user.email
                      ? "Kết nối hoặc liên kết thêm ví Varial (SEP-53)"
                      : "Xác thực lại hoặc đổi ví Varial (SEP-53)"
                  }
                  className="hidden sm:inline-flex"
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
                >
                  {connectingWallet ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <WalletCards className="h-3.5 w-3.5" />
                  )}
                  <span>{connectingWallet ? "Đang kết nối…" : "Kết nối ví"}</span>
                </Button>
              )
            )}

            <NotificationBellPopover
              inboxHref={VPAY_ROUTES.APP_NOTIFICATIONS}
              settingsHref={VPAY_ROUTES.APP_SETTINGS}
            />

            {user && (
              <Button type="button" variant="ghost" size="sm" onClick={handleSignOut} disabled={signingOut} aria-label="Đăng xuất">
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Đăng xuất</span>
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
            <div className="mb-2 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
              Điều hướng Ký quỹ
            </div>
            <nav className="space-y-1">
              {SIDEBAR_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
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
            </nav>

            {(canResolve || isAdmin) && (
              <div className="mt-4 space-y-1.5 border-t border-border pt-3">
                {canResolve && (
                  <Link
                    href={VPAY_ROUTES.ARBITRATION_CASES}
                    className="flex items-center justify-between rounded-lg bg-surface-low px-3 py-2 text-xs font-semibold text-vpay-ink transition-colors hover:bg-surface-container"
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
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-vpay-muted transition-colors hover:bg-surface-low hover:text-vpay-ink"
                  >
                    <span className="flex items-center gap-2">
                      <Shield className="h-4 w-4 text-vpay-ink" />
                      Cổng Quản trị vận hành
                    </span>
                  </Link>
                )}
              </div>
            )}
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
              {user ? user.name : "Xác thực ví SEP-53"}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-vpay-muted">
              {user
                ? user.disabled
                  ? "Tài khoản đang bị hạn chế thao tác mới."
                  : linkedWallets.length > 0
                    ? `Đã xác minh ${linkedWallets.length} ví trên Stellar Testnet.`
                    : "Chưa liên kết ví Stellar. Kết nối Varial để tạo giao dịch và ký quỹ USDC."
                : "Kết nối ví Varial để tạo giao dịch và ký xác nhận Soroban."}
            </p>
            {user && !user.disabled && (
              <Button
                type="button"
                variant={linkedWallets.length === 0 ? "accent" : "outline"}
                size="sm"
                className="mt-3 w-full"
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
              <p className="mt-2 text-[11px] leading-snug text-vpay-danger">
                {sessionError}
              </p>
            )}
            {!sessionError && walletNotice && (
              <p className="mt-2 text-[11px] leading-snug text-vpay-emerald-deep">
                {walletNotice}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-border bg-surface-lowest px-3.5 py-3 text-[11px] text-vpay-muted">
            <div className="flex items-center justify-between font-semibold text-vpay-ink">
              <span>Powered by Stellar</span>
              <span className="h-2 w-2 rounded-full bg-vpay-emerald" />
            </div>
            <p className="mt-1 font-mono-tabular text-[10px]">
              Soroban Testnet • USDC Escrow
            </p>
          </div>
        </aside>

        {mobileOpen && (
          <div className="fixed inset-0 top-16 z-30 bg-vpay-charcoal/40 lg:hidden">
            <div className="flex h-full w-72 flex-col justify-between overflow-y-auto border-r border-border bg-surface-lowest p-4 shadow-elevated">
              <div>
                <div className="mb-3 flex gap-1 rounded-lg bg-surface-low p-1">
                  {(
                    [
                      { value: "BUYER", label: "Mua", show: true },
                      { value: "SELLER", label: "Bán", show: true },
                      {
                        value: "ARBITRATOR",
                        label: "Trọng tài",
                        show: canResolve,
                      },
                    ] as const
                  )
                    .filter((item) => item.show)
                    .map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => {
                          setMobileOpen(false);
                          handleRoleChange(item.value);
                        }}
                        className={cn(
                          "flex-1 rounded-md py-1.5 text-xs font-semibold",
                          role === item.value
                            ? "bg-primary text-white"
                            : "text-vpay-muted"
                        )}
                      >
                        {item.label}
                      </button>
                    ))}
                </div>
                <nav className="space-y-1">
                  {SIDEBAR_NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = isNavActive(item);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMobileOpen(false)}
                        className={cn(
                          "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                          active
                            ? "bg-primary text-white"
                            : "text-vpay-ink hover:bg-surface-low"
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {item.label}
                      </Link>
                    );
                  })}
                </nav>
              </div>

              <div className="mt-4 space-y-3 border-t border-border pt-3 text-[11px] text-vpay-muted">
                {user && !user.disabled && (
                  <Button
                    type="button"
                    variant={linkedWallets.length === 0 ? "accent" : "outline"}
                    size="sm"
                    className="w-full"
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
                <div>
                  <div className="font-semibold text-vpay-ink">
                    Powered by Stellar
                  </div>
                  <p className="mt-0.5">Soroban Testnet • USDC Escrow</p>
                </div>
              </div>
            </div>
          </div>
        )}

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
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface-lowest/95 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-6">
          {MOBILE_BOTTOM_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex min-w-0 flex-col items-center justify-center gap-1 px-0.5 py-2 text-[10px] font-medium transition-colors sm:text-[11px]",
                  active ? "font-semibold text-vpay-ink" : "text-vpay-muted"
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-9 items-center justify-center rounded-full transition-colors sm:w-10",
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
