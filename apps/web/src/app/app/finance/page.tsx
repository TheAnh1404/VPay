import { AppShell } from "@/components/layout/AppShell";
import { FinanceOverviewView } from "@/components/features/finance/FinanceOverviewView";

export default function Page() {
  return (
    <AppShell
      pageTitle="Ví XLM & Biên nhận"
      pageSubtitle="Theo dõi số dư Horizon Testnet, XLM đang ký quỹ và lịch sử lệnh Soroban."
    >
      <FinanceOverviewView />
    </AppShell>
  );
}
