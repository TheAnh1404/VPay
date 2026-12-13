"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Lock,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

interface AuthSplitShellProps {
  children: React.ReactNode;
  badgeText?: string;
  asideTitle?: string;
  asideDescription?: string;
  maxWidthClass?: string;
}

const AUTH_NAV_SHORTCUTS = [
  { label: "Thiết lập ví", href: VPAY_ROUTES.ONBOARDING },
  { label: "Khôi phục ví", href: VPAY_ROUTES.RECOVERY },
  { label: "Trợ giúp", href: VPAY_ROUTES.HELP },
  { label: "Chính sách", href: VPAY_ROUTES.POLICIES },
];

export function AuthSplitShell({
  children,
  badgeText = "Ký quỹ an toàn USDC • Stellar Testnet",
  asideTitle = "Một tài khoản để mua và bán an toàn trên VPay.",
  asideDescription = "Người bán tạo giao dịch và gửi lời mời. Người mua xem điều khoản, khóa tiền ký quỹ và chỉ giải ngân khi đã hài lòng với hàng nhận.",
  maxWidthClass = "max-w-md",
}: AuthSplitShellProps) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen flex-col bg-surface lg:flex-row">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-primary p-10 text-white lg:flex lg:w-[42%] xl:w-[40%]">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-vpay-lime/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-0 h-72 w-72 rounded-full bg-vpay-emerald/20 blur-3xl" />

        <div className="relative z-10 flex items-center justify-between gap-3">
          <Link
            href={VPAY_ROUTES.HOME}
            className="flex items-center gap-2.5 transition-opacity hover:opacity-90"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-vpay-lime text-vpay-lime-ink shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <span className="block text-lg font-bold leading-none tracking-tight text-white">
                VPay
              </span>
              <span className="mt-0.5 block text-[11px] font-semibold uppercase tracking-wider text-vpay-lime">
                Escrow Platform
              </span>
            </div>
          </Link>

          <Link
            href={VPAY_ROUTES.HOME}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/85 transition-colors hover:bg-white/10"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Trang chủ
          </Link>
        </div>

        <div className="relative z-10 my-10 space-y-6">
          <Badge variant="accent" className="border-none">
            {badgeText}
          </Badge>

          <p className="text-3xl font-bold leading-tight tracking-tight text-white xl:text-4xl">
            {asideTitle}
          </p>

          <p className="text-sm leading-relaxed text-white/75">
            {asideDescription}
          </p>

          <div className="space-y-3 pt-2">
            <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3.5">
              <WalletCards className="mt-0.5 h-4 w-4 shrink-0 text-vpay-lime" />
              <div>
                <p className="text-xs font-semibold text-white">
                  Đăng nhập Email hoặc ví Varial
                </p>
                <p className="mt-0.5 text-xs text-white/70">
                  Dùng tài khoản Email để quản lý giao dịch và liên kết nhiều ví Varial, hoặc đăng nhập trực tiếp bằng ví.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3.5">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald-soft" />
              <div>
                <p className="text-xs font-semibold text-white">
                  Ký quỹ USDC, hỗ trợ định giá VND
                </p>
                <p className="mt-0.5 text-xs text-white/70">
                  Phí nền tảng 0%, hậu kiểm mặc định 72 giờ và minh bạch trạng thái giữ tiền từ lúc khóa đến khi giải ngân.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/10 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold uppercase tracking-wider text-vpay-emerald-soft">
                Bảo chứng tự động
              </span>
              <span className="inline-flex items-center gap-1 font-medium text-vpay-lime">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Stellar Testnet
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-white/90">
                Không giữ khóa bí mật ví
              </span>
              <span className="inline-flex items-center gap-1 font-mono-tabular text-xs font-bold text-white">
                <Lock className="h-3 w-3 text-vpay-lime" />
                Non-custodial
              </span>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-4 border-t border-white/10 pt-5 text-xs text-white/70">
          <Link href={VPAY_ROUTES.HOW_IT_WORKS} className="hover:text-white">
            Cơ chế ký quỹ
          </Link>
          <Link href={VPAY_ROUTES.PRICING} className="hover:text-white">
            Biểu phí
          </Link>
          <Link href={VPAY_ROUTES.HELP} className="hover:text-white">
            Trợ giúp
          </Link>
          <Link href={VPAY_ROUTES.POLICIES} className="hover:text-white">
            Chính sách
          </Link>
        </div>
      </aside>

      <div className="flex flex-1 flex-col justify-between">
        <header className="flex items-center justify-between border-b border-border bg-surface-lowest px-4 py-3 lg:hidden">
          <Link href={VPAY_ROUTES.HOME} className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-vpay-lime">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <span className="text-base font-bold text-vpay-ink">VPay</span>
          </Link>
          <Link
            href={VPAY_ROUTES.HOME}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Về trang chủ
          </Link>
        </header>

        <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-6 lg:px-10 lg:py-12">
          <div className={cn("w-full", maxWidthClass)}>{children}</div>
        </main>

        <footer className="border-t border-border/80 bg-surface-lowest/80 px-4 py-3 sm:px-6">
          <nav
            aria-label="Liên kết tài khoản"
            className="mx-auto flex max-w-2xl flex-wrap items-center justify-center gap-x-2 gap-y-1.5 text-xs"
          >
            {AUTH_NAV_SHORTCUTS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "inline-flex min-h-9 items-center rounded-lg px-2.5 py-1 font-medium transition-colors",
                    active
                      ? "bg-primary text-vpay-lime"
                      : "text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </footer>
      </div>
    </div>
  );
}
