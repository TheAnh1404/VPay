import { AppShell } from "@/components/layout/AppShell";
import { FinanceDetailView } from "@/components/features/finance/FinanceDetailView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Chi tiết tài chính ký quỹ"
      pageSubtitle="Phân bổ tài sản ký quỹ giữa các bên và đối soát biên nhận trên Stellar Testnet."
    >
      <FinanceDetailView financeId={id} />
    </AppShell>
  );
}
