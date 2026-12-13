"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ShieldCheck,
  ArrowRight,
  Wallet,
  Menu,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useSession } from "@/components/live/session";
import { truncateMiddle } from "@/lib/formatters";
import { authHref, VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

export interface PublicHeaderProps {
  className?: string;
  compact?: boolean;
}

const PUBLIC_NAV_LINKS = [
  { label: "Cơ chế ký quỹ", href: VPAY_ROUTES.HOW_IT_WORKS },
  { label: "Biểu phí", href: VPAY_ROUTES.PRICING },
  { label: "Tham gia lời mời", href: VPAY_ROUTES.JOIN_ROOT },
  { label: "Trợ giúp", href: VPAY_ROUTES.HELP },
  { label: "Chính sách", href: VPAY_ROUTES.POLICIES },
];

const AUTH_PATHS = new Set<string>([
  VPAY_ROUTES.LOGIN,
  VPAY_ROUTES.REGISTER,
  VPAY_ROUTES.VERIFY_EMAIL,
  VPAY_ROUTES.RESET_PASSWORD,
]);

function SearchQueryBridge({
  onChange,
}: {
  onChange: (qs: string, nextParam: string | null) => void;
}) {
  const searchParams = useSearchParams();
  const qs = searchParams.toString();
  const nextParam = searchParams.get("next");

  useEffect(() => {
    onChange(qs, nextParam);
  }, [qs, nextParam, onChange]);

  return null;
}

export function PublicHeader({ className, compact = false }: PublicHeaderProps) {
  const pathname = usePathname() ?? VPAY_ROUTES.HOME;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [queryInfo, setQueryInfo] = useState<{ qs: string; nextParam: string | null }>({
    qs: "",
    nextParam: null,
  });
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);

  const session = useSession();
  const { user, identity } = session;
  const sessionLoading = user === undefined && !session.error;

  const isAuthPage = AUTH_PATHS.has(pathname);
  const currentPathWithQuery = queryInfo.qs ? `${pathname}?${queryInfo.qs}` : pathname;
  const nextTarget = isAuthPage
    ? (queryInfo.nextParam ?? VPAY_ROUTES.APP_DASHBOARD)
    : pathname === VPAY_ROUTES.HOME && queryInfo.nextParam
      ? queryInfo.nextParam
      : currentPathWithQuery;

  const loginHref = authHref(VPAY_ROUTES.LOGIN, nextTarget);
  const registerHref = authHref(VPAY_ROUTES.REGISTER, nextTarget);

  const handleQueryChange = useCallback(
    (qs: string, nextParam: string | null) => {
      setQueryInfo((prev) =>
        prev.qs === qs && prev.nextParam === nextParam
          ? prev
          : { qs, nextParam }
      );
    },
    []
  );

  useEffect(() => {
    if (!mobileMenuOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        menuButtonRef.current?.focus();
      }
      return;
    }

    wasOpenRef.current = true;
    const firstFocusable = drawerRef.current?.querySelector<HTMLElement>(
      "a[href], button:not([disabled])"
    );
    firstFocusable?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileMenuOpen(false);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileMenuOpen]);

  return (
    <header
      className={cn(
        "sticky top-0 z-40 w-full border-b border-border/80 bg-surface/90 backdrop-blur-md",
        className
      )}
    >
      <Suspense fallback={null}>
        <SearchQueryBridge onChange={handleQueryChange} />
      </Suspense>

      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          {!compact && (
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-vpay-ink hover:bg-surface-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vpay-emerald md:hidden"
              aria-label={mobileMenuOpen ? "Đóng menu điều hướng" : "Mở menu điều hướng"}
              aria-expanded={mobileMenuOpen}
              aria-controls="public-mobile-nav"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>
          )}

          <Link
            href={VPAY_ROUTES.HOME}
            className="flex items-center gap-2.5 transition-opacity hover:opacity-90"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-vpay-lime shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div className="flex flex-col">
              <span className="text-base font-bold leading-none tracking-tight text-vpay-ink">
                VPay
              </span>
              <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-vpay-emerald">
                Stellar Escrow
              </span>
            </div>
          </Link>

          <Badge variant="emerald" className="hidden sm:inline-flex">
            USDC &amp; VND • Stellar
          </Badge>
        </div>

        {!compact && (
          <nav
            aria-label="Điều hướng chính"
            className="hidden items-center gap-5 text-sm font-medium text-vpay-muted md:flex"
          >
            {PUBLIC_NAV_LINKS.map((item) => {
              const active =
                pathname === item.href ||
                pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "transition-colors hover:text-vpay-ink",
                    active && "font-semibold text-vpay-ink"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}

        <div className="flex items-center gap-2">
          {sessionLoading ? (
            <div className="flex items-center gap-2" aria-busy="true" aria-label="Đang tải phiên đăng nhập">
              <span className="hidden h-9 w-28 animate-pulse rounded-lg bg-surface-container sm:inline-block" />
              <span className="h-9 w-24 animate-pulse rounded-lg bg-surface-container" />
            </div>
          ) : (
            <>
              {!compact && user?.address ? (
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="hidden min-h-9 font-mono-tabular text-xs lg:inline-flex"
                >
                  <Link href={VPAY_ROUTES.APP_DASHBOARD}>
                    <span className="h-2 w-2 rounded-full bg-vpay-emerald" />
                    {truncateMiddle(user.address, 5, 4)}
                  </Link>
                </Button>
              ) : null}

              {user ? (
                <Button variant="ghost" size="sm" asChild className="hidden min-h-9 sm:inline-flex">
                  <Link href={VPAY_ROUTES.APP_DASHBOARD}>
                    <Wallet className="h-4 w-4" />
                    Bảng điều khiển
                  </Link>
                </Button>
              ) : !identity ? (
                <Button variant="ghost" size="sm" asChild className="hidden min-h-9 sm:inline-flex">
                  <Link href={registerHref}>Tạo tài khoản</Link>
                </Button>
              ) : null}

              {user ? (
                <Button variant="accent" size="sm" asChild className="min-h-9">
                  <Link href={VPAY_ROUTES.APP_TX_NEW}>
                    Tạo ký quỹ mới
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              ) : (
                <Button variant="accent" size="sm" asChild className="min-h-9">
                  <Link href={loginHref}>
                    Đăng nhập
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {!compact && mobileMenuOpen && (
        <div
          className="fixed inset-x-0 bottom-0 top-16 z-30 bg-vpay-charcoal/40 md:hidden"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setMobileMenuOpen(false);
            }
          }}
        >
          <div
            ref={drawerRef}
            id="public-mobile-nav"
            role="dialog"
            aria-modal="true"
            aria-label="Menu điều hướng công khai"
            className="border-t border-border bg-surface-lowest px-4 py-3 shadow-elevated"
          >
            <nav className="flex flex-col gap-1" aria-label="Liên kết công khai">
              {PUBLIC_NAV_LINKS.map((item) => {
                const active =
                  pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "min-h-9 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-primary text-white"
                        : "text-vpay-ink hover:bg-surface-low"
                    )}
                  >
                    {item.label}
                  </Link>
                );
              })}

              <div className="mt-2 flex items-center gap-2 border-t border-border pt-3">
                {sessionLoading ? (
                  <>
                    <span className="h-9 flex-1 animate-pulse rounded-lg bg-surface-container" />
                    <span className="h-9 flex-1 animate-pulse rounded-lg bg-surface-container" />
                  </>
                ) : (
                  <>
                    <Button variant="outline" size="sm" asChild className="min-h-9 flex-1">
                      <Link
                        href={identity ? VPAY_ROUTES.APP_DASHBOARD : loginHref}
                        onClick={() => setMobileMenuOpen(false)}
                      >
                        {identity ? "Bảng điều khiển" : "Đăng nhập"}
                      </Link>
                    </Button>
                    {!identity && (
                      <Button variant="default" size="sm" asChild className="min-h-9 flex-1">
                        <Link
                          href={registerHref}
                          onClick={() => setMobileMenuOpen(false)}
                        >
                          Tạo tài khoản
                        </Link>
                      </Button>
                    )}
                  </>
                )}
              </div>
            </nav>
          </div>
        </div>
      )}
    </header>
  );
}
