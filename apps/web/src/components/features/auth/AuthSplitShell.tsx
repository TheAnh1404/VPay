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
  { label: "Đăng nhập Varial", href: VPAY_ROUTES.LOGIN },
  { label: "Hướng dẫn tạo ví", href: VPAY_ROUTES.REGISTER },
  { label: "Thiết lập Testnet", href: VPAY_ROUTES.ONBOARDING },
  { label: "Khôi phục truy cập", href: VPAY_ROUTES.RECOVERY },
];

export function AuthSplitShell({
  children,
  badgeText = "Varial SEP-53 × Stellar Testnet",
  asideTitle = "Xác thực không mật khẩu bằng chữ ký ví Varial.",
  asideDescription = "VPay dùng chữ ký thông điệp SEP-53 trên Stellar Testnet để mở khóa giao dịch ký quỹ XLM và hợp đồng thông minh Soroban.",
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
              <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-wider text-vpay-lime">
                Stellar Escrow
              </span>
            </div>
          </Link>

          <Link
            href={VPAY_ROUTES.HOME}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/85 transition-colors hover:bg-white/10"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Trang chủ
          </Link>
        </div>

        <div className="relative z-10 my-10 space-y-6">
          <Badge variant="accent" className="border-none">
            {badgeText}
          </Badge>

          <h1 className="text-3xl font-bold leading-tight tracking-tight text-white xl:text-4xl">
            {asideTitle}
          </h1>

          <p className="text-sm leading-relaxed text-white/75">
            {asideDescription}
          </p>

          <div className="space-y-3 pt-2">
            <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3.5">
              <WalletCards className="mt-0.5 h-4 w-4 shrink-0 text-vpay-lime" />
              <div>
                <p className="text-xs font-semibold text-white">
                  Non-custodial: VPay không bao giờ giữ khóa bí mật
                </p>
                <p className="mt-0.5 text-[11px] text-white/65">
                  Chỉ ký challenge SEP-53 trong tiện ích Varial để nhận cookie phiên HttpOnly 24h.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3.5">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald-soft" />
              <div>
                <p className="text-xs font-semibold text-white">
                  Tài sản XLM trên mạng Test SDF Network
                </p>
                <p className="mt-0.5 text-[11px] text-white/65">
                  Phí nền tảng 0 XLM, hậu kiểm mặc định 72 giờ và đối soát trực tiếp trên Soroban.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/10 p-4">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold uppercase tracking-wider text-vpay-emerald-soft">
                Giao thức bảo chứng
              </span>
              <span className="inline-flex items-center gap-1 font-medium text-vpay-lime">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Soroban Testnet
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-white/90">
                Xác thực chữ ký Ed25519
              </span>
              <span className="inline-flex items-center gap-1 font-mono-tabular text-xs font-bold text-white">
                <Lock className="h-3 w-3 text-vpay-lime" />
                SEP-53
              </span>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-4 border-t border-white/10 pt-5 text-xs text-white/65">
          <Link href={VPAY_ROUTES.HOW_IT_WORKS} className="hover:text-white">
            Cơ chế ký quỹ
          </Link>
          <Link href={VPAY_ROUTES.PRICING} className="hover:text-white">
            Biểu phí XLM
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
            className="inline-flex items-center gap-1 text-xs font-semibold text-vpay-muted hover:text-vpay-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Về trang chủ
          </Link>
        </header>

        <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-6 lg:px-10 lg:py-12">
          <div className={cn("w-full", maxWidthClass)}>{children}</div>
        </main>

        <footer className="border-t border-border/80 bg-surface-lowest/80 px-4 py-3 sm:px-6">
          <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[11px]">
            <span className="font-semibold uppercase tracking-wider text-vpay-muted">
              Truy cập VPay:
            </span>
            {AUTH_NAV_SHORTCUTS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "rounded-md px-2 py-0.5 font-medium transition-colors",
                    active
                      ? "bg-primary text-vpay-lime"
                      : "text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </footer>
      </div>
    </div>
  );
}
