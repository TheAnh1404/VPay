import { AppShell } from "@/components/layout/AppShell";
import { SellerCreateWizard } from "@/components/features/seller/SellerCreateWizard";

export default function Page() {
  return (
    <AppShell
      defaultRole="SELLER"
      pageTitle="Tạo giao dịch ký quỹ mới"
      pageSubtitle="Thiết lập điều khoản sản phẩm, giá VND/USDC và thời hạn hậu kiểm trên Stellar Testnet."
    >
      <SellerCreateWizard />
    </AppShell>
  );
}
