"use client";

import { PublicHeader } from "@/components/layout/PublicHeader";
import { PublicFooter } from "@/components/layout/PublicFooter";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { VPAY_ROUTES } from "@/lib/routes";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="flex min-h-screen flex-col bg-surface text-vpay-ink">
      <PublicHeader compact />
      <main className="mx-auto flex w-full max-w-3xl flex-1 items-center px-4 py-12 sm:px-6">
        <StateDisplay
          variant="error"
          title="Chưa tải được trang"
          description="Hãy thử tải lại để đồng bộ trạng thái mới nhất của giao dịch từ máy chủ VPay và Stellar Testnet."
          actionLabel="Thử lại"
          onAction={reset}
          secondaryActionLabel="Về tổng quan"
          secondaryActionHref={VPAY_ROUTES.APP_DASHBOARD}
          className="w-full"
        />
      </main>
      <PublicFooter />
    </div>
  );
}
