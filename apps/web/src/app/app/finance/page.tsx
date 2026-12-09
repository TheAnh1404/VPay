import { AppShell } from "@/components/layout/AppShell";
import { FinanceOverviewView } from "@/components/features/finance/FinanceOverviewView";

export default function Page() {
  return (
    <AppShell
      pageTitle="Ví USDC/XLM & Biên nhận"
      pageSubtitle="Theo dõi số dư USDC, XLM trả phí mạng trên Horizon và lịch sử lệnh Soroban."
    >
      <FinanceOverviewView />
    </AppShell>
  );
}
