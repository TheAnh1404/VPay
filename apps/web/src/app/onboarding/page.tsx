import { AuthSplitShell } from "@/components/features/auth/AuthSplitShell";
import { OnboardingClient } from "@/components/features/auth/OnboardingClient";

export default function Page() {
  return (
    <AuthSplitShell
      badgeText="Thiết lập Varial • Stellar Testnet"
      asideTitle="Sẵn sàng ký quỹ USDC trong chưa đầy 1 phút."
      asideDescription="Kết nối ví Varial trên mạng Testnet để tạo đơn ký quỹ hoặc chấp nhận lời mời giao dịch an toàn."
      maxWidthClass="max-w-lg"
    >
      <OnboardingClient />
    </AuthSplitShell>
  );
}
