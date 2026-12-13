import { PublicHeader } from "@/components/layout/PublicHeader";
import { PublicFooter } from "@/components/layout/PublicFooter";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { VPAY_ROUTES } from "@/lib/routes";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-surface text-vpay-ink">
      <PublicHeader compact />
      <main className="mx-auto flex w-full max-w-3xl flex-1 items-center px-4 py-12 sm:px-6">
        <StateDisplay
          variant="not_found"
          headingAs="h1"
          title="Không tìm thấy trang"
          description="Kiểm tra lại đường dẫn hoặc dán mã mời / liên kết người bán gửi để mở giao dịch ký quỹ."
          actionLabel="Nhập lời mời"
          actionHref={VPAY_ROUTES.JOIN_ROOT}
          secondaryActionLabel="Về trang chủ"
          secondaryActionHref={VPAY_ROUTES.HOME}
          className="w-full"
        />
      </main>
      <PublicFooter />
    </div>
  );
}
