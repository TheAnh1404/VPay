"use client";

import { PublicHeader } from "@/components/layout/PublicHeader";
import { PublicFooter } from "@/components/layout/PublicFooter";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { TechDetails } from "@/components/shared/TechDetails";
import { VPAY_ROUTES } from "@/lib/routes";

export default function ErrorPage({
  error,
  reset,
}: {
  error?: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-surface text-vpay-ink">
      <PublicHeader compact />
      <main className="mx-auto flex w-full max-w-3xl flex-1 items-center px-4 py-12 sm:px-6">
        <StateDisplay
          variant="error"
          headingAs="h1"
          title="Chưa tải được trang"
          description="Đã xảy ra sự cố tạm thời khi hiển thị trang. Hãy thử tải lại để đồng bộ dữ liệu mới nhất từ VPay."
          actionLabel="Thử lại"
          onAction={reset}
          secondaryActionLabel="Về tổng quan"
          secondaryActionHref={VPAY_ROUTES.APP_DASHBOARD}
          className="w-full"
        >
          {error?.digest ? (
            <TechDetails summary="Mã tham chiếu sự cố">
              <p className="font-mono-tabular">Digest: {error.digest}</p>
            </TechDetails>
          ) : null}
        </StateDisplay>
      </main>
      <PublicFooter />
    </div>
  );
}
