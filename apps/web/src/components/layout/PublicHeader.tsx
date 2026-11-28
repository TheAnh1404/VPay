"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ShieldCheck,
  ArrowRight,
  Wallet,
  LogIn,
  Menu,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { usePublicIdentity } from "@/components/live/session";
import { truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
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

export function PublicHeader({ className, compact = false }: PublicHeaderProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { user, connect } = usePublicIdentity();
  const [connecting, setConnecting] = useState(false);

  const handleQuickConnect = async () => {
    setConnecting(true);
    try {
      await connect();
    } catch {
      // Errors are surfaced on /login or WalletGate; header keeps flow non-blocking
    } finally {
      setConnecting(false);
    }
  };

  return (
    <header
      className={cn(
        "sticky top-0 z-40 w-full border-b border-border/80 bg-surface/90 backdrop-blur-md",
        className
      )}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          {!compact && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-vpay-ink hover:bg-surface-low md:hidden"
              aria-label="Mở menu điều hướng"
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
            XLM Testnet × Soroban
          </Badge>
        </div>

        {!compact && (
          <nav className="hidden items-center gap-5 text-sm font-medium text-vpay-muted md:flex">
            {PUBLIC_NAV_LINKS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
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
          {!compact &&
            (user ? (
              <Button
                variant="outline"
                size="sm"
                asChild
                className="hidden font-mono-tabular text-xs lg:inline-flex"
              >
                <Link href={VPAY_ROUTES.APP_DASHBOARD}>
                  <span className="h-2 w-2 rounded-full bg-vpay-emerald" />
                  {truncateMiddle(user.address, 5, 4)}
                </Link>
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                asChild
                className="hidden lg:inline-flex"
              >
                <Link href={VPAY_ROUTES.LOGIN}>
                  <LogIn className="h-4 w-4" />
                  Đăng nhập Varial
                </Link>
              </Button>
            ))}

          <Button
            variant="ghost"
            size="sm"
            asChild
            className="hidden sm:inline-flex"
          >
            <Link href={VPAY_ROUTES.APP_DASHBOARD}>
              <Wallet className="h-4 w-4" />
              Bảng điều khiển
            </Link>
          </Button>

          {user ? (
            <Button variant="accent" size="sm" asChild>
              <Link href={VPAY_ROUTES.APP_TX_NEW}>
                Tạo ký quỹ mới
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          ) : (
            <Button
              variant="accent"
              size="sm"
              type="button"
              disabled={connecting}
              onClick={handleQuickConnect}
              asChild={false}
            >
              <span>{connecting ? "Đang kết nối..." : "Kết nối Varial"}</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {!compact && mobileMenuOpen && (
        <div className="border-t border-border bg-surface-lowest px-4 py-3 shadow-elevated md:hidden">
          <nav className="flex flex-col gap-1">
            {PUBLIC_NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={cn(
                  "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  pathname === item.href
                    ? "bg-primary text-white"
                    : "text-vpay-ink hover:bg-surface-low"
                )}
              >
                {item.label}
              </Link>
            ))}
            <div className="mt-2 flex items-center gap-2 border-t border-border pt-2">
              <Button variant="outline" size="sm" asChild className="flex-1">
                <Link
                  href={VPAY_ROUTES.LOGIN}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {user ? truncateMiddle(user.address, 4, 4) : "Đăng nhập"}
                </Link>
              </Button>
              <Button variant="default" size="sm" asChild className="flex-1">
                <Link
                  href={VPAY_ROUTES.APP_DASHBOARD}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Bảng điều khiển
                </Link>
              </Button>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
