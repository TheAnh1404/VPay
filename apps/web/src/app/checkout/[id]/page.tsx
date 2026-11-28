import { AppShell } from "@/components/layout/AppShell";
import { CheckoutSelectClient } from "@/components/features/transactions/CheckoutSelectClient";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      requireAuth
      defaultRole="BUYER"
      pageTitle="Ký nạp ký quỹ XLM"
      pageSubtitle="Kiểm tra thời hạn giữ chỗ và ký lệnh fund trên Soroban bằng ví Varial"
    >
      <CheckoutSelectClient txId={id} />
    </AppShell>
  );
}
