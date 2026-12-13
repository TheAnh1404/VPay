import { InviteEntry } from "@/components/features/public/InviteEntry";
import { PublicFrame } from "@/components/live/public";
import { Badge } from "@/components/ui/badge";

export default function Page() {
  return (
    <PublicFrame>
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
        <div className="space-y-2 text-center">
          <Badge variant="emerald">Ký quỹ an toàn USDC • Stellar Testnet</Badge>
          <h1 className="text-3xl font-bold tracking-tight text-vpay-ink">
            Tham gia giao dịch ký quỹ USDC
          </h1>
          <p className="text-sm text-vpay-muted">
            Nhập mã mời 64 ký tự hoặc dán liên kết lời mời từ người bán để xem
            điều khoản, chọn ví và khóa tiền an toàn.
          </p>
        </div>
        <InviteEntry />
      </main>
    </PublicFrame>
  );
}
