import { AppShell } from "@/components/layout/AppShell";
import { SellerOrdersView } from "@/components/features/seller/SellerOrdersView";

export default function Page() {
  return (
    <AppShell
      defaultRole="SELLER"
      pageTitle="Đơn hàng Người bán"
      pageSubtitle="Quản lý toàn bộ giao dịch bán hàng, bàn giao vận đơn và tiến độ giải ngân ký quỹ."
    >
      <SellerOrdersView />
    </AppShell>
  );
}
