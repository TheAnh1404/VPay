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
      pageTitle="Thanh toán ký quỹ an toàn"
      pageSubtitle="Kiểm tra ví Varial, số dư khả dụng và xác nhận khóa tiền vào giao dịch"
    >
      <CheckoutSelectClient txId={id} />
    </AppShell>
  );
}
