import { AppShell } from "@/components/layout/AppShell";
import { FinanceOverviewView } from "@/components/features/finance/FinanceOverviewView";

export default function Page() {
  return (
    <AppShell
      pageTitle="Ví USDC/XLM & Biên nhận"
      pageSubtitle="Theo dõi số dư USDC, XLM trả phí mạng và lịch sử lệnh ký quỹ."
    >
      <FinanceOverviewView />
    </AppShell>
  );
}
