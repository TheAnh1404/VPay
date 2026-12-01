import { AppShell } from "@/components/layout/AppShell";
import { DashboardView } from "@/components/features/dashboard/DashboardView";

export default function Page() {
  return (
    <AppShell
      pageTitle="Tổng quan ký quỹ"
      pageSubtitle="Theo dõi dòng tiền USDC/XLM, giao dịch cần xử lý và hoạt động trên Stellar Testnet."
    >
      <DashboardView />
    </AppShell>
  );
}
