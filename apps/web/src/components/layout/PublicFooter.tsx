import React from "react";
import Link from "next/link";
import { ShieldCheck, Lock, Globe } from "lucide-react";
import { VPAY_ROUTES } from "@/lib/routes";
import { Separator } from "@/components/ui/separator";

export function PublicFooter() {
  return (
    <footer className="border-t border-border bg-surface-lowest">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-8 md:grid-cols-5">
          <div className="space-y-3 md:col-span-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-vpay-lime">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <span className="text-base font-bold tracking-tight text-vpay-ink">
                VPay Escrow
              </span>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-vpay-muted">
              Nền tảng ký quỹ thương mại sử dụng ví Varial trên mạng lưới Stellar
              Testnet. Tiền thanh toán bằng USDC được bảo vệ minh bạch và chỉ giải
              ngân khi điều kiện giao dịch hoàn tất.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-medium text-vpay-muted">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-vpay-emerald" />
                Ký quỹ USDC an toàn
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5 text-vpay-emerald" />
                Hỗ trợ VND • Stellar Testnet
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
              Nền tảng &amp; Hướng dẫn
            </h4>
            <ul className="space-y-2 text-sm text-vpay-ink">
              <li>
                <Link
                  href={VPAY_ROUTES.HOW_IT_WORKS}
                  className="hover:text-vpay-emerald hover:underline"
                >
                  Cơ chế ký quỹ
                </Link>
              </li>
              <li>
                <Link
                  href={VPAY_ROUTES.PRICING}
                  className="hover:text-vpay-emerald hover:underline"
                >
                  Phí &amp; tài sản ký quỹ
                </Link>
              </li>
              <li>
                <Link
                  href={VPAY_ROUTES.HELP}
                  className="hover:text-vpay-emerald hover:underline"
                >
                  Trung tâm trợ giúp
                </Link>
              </li>
              <li>
                <Link
                  href={VPAY_ROUTES.POLICIES}
                  className="hover:text-vpay-emerald hover:underline"
                >
                  Chính sách &amp; Bảo vệ
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
              Giao dịch &amp; Tham gia
            </h4>
            <ul className="space-y-2 text-sm text-vpay-ink">
              <li>
                <Link
                  href={VPAY_ROUTES.JOIN_ROOT}
                  className="hover:text-vpay-emerald hover:underline"
                >
                  Tham gia qua mã mời
                </Link>
              </li>
              <li>
                <Link
                  href={VPAY_ROUTES.TESTNET}
                  className="hover:text-vpay-emerald hover:underline"
                >
                  Chuẩn bị ví Testnet
                </Link>
              </li>
              <li>
                <Link
                  href={VPAY_ROUTES.APP_TX_NEW}
                  className="hover:text-vpay-emerald hover:underline"
                >
                  Tạo giao dịch ký quỹ
                </Link>
              </li>
              <li>
                <Link
                  href={VPAY_ROUTES.APP_DASHBOARD}
                  className="hover:text-vpay-emerald hover:underline"
                >
                  Bảng điều khiển
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
              Tài khoản &amp; Ví
            </h4>
            <ul className="space-y-2 text-sm text-vpay-ink">
              <li>
                <Link
                  href={VPAY_ROUTES.LOGIN}
                  className="hover:text-vpay-emerald hover:underline"
                >
                  Đăng nhập
                </Link>
              </li>
              <li>
                <Link
                  href={VPAY_ROUTES.REGISTER}
                  className="hover:text-vpay-emerald hover:underline"
                >
                  Tạo tài khoản
                </Link>
              </li>
              <li>
                <Link
                  href={VPAY_ROUTES.ONBOARDING}
                  className="hover:text-vpay-emerald hover:underline"
                >
                  Hướng dẫn thiết lập ví
                </Link>
              </li>
              <li>
                <Link
                  href={VPAY_ROUTES.RECOVERY}
                  className="hover:text-vpay-emerald hover:underline"
                >
                  Khôi phục truy cập
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <Separator className="my-8" />

        <div className="flex flex-col items-start justify-between gap-3 text-xs text-vpay-muted sm:flex-row sm:items-center">
          <p>
            © 2026 VPay Escrow. Giao thức ký quỹ USDC &amp; VND bảo vệ thanh toán hai
            chiều trên Stellar Testnet.
          </p>
          <div className="flex flex-wrap items-center gap-4 font-mono-tabular">
            <span>Stellar Testnet • USDC &amp; VND Escrow</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
