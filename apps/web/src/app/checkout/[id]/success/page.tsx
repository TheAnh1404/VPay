import { AppShell } from "@/components/layout/AppShell";
import { CheckoutSuccessClient } from "@/components/features/checkout/CheckoutSuccessClient";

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
      pageTitle="Xác nhận ký quỹ thành công"
      pageSubtitle="Biên nhận khóa ký quỹ và bằng chứng giao dịch trên Stellar Testnet"
    >
      <CheckoutSuccessClient txId={id} />
    </AppShell>
  );
}
