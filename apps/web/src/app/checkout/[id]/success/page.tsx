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
      pageTitle="Biên nhận ký quỹ thành công"
      pageSubtitle="Xác nhận giao dịch đã được bảo vệ và hướng dẫn các bước tiếp theo"
    >
      <CheckoutSuccessClient txId={id} />
    </AppShell>
  );
}
