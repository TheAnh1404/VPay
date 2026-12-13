import { AppShell } from "@/components/layout/AppShell";
import { SellerShipmentView } from "@/components/features/seller/SellerShipmentView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      defaultRole="SELLER"
      pageTitle="Khai báo vận đơn giao đi"
      pageSubtitle="Nhập mã vận đơn chiều giao đi sau khi tài sản ký quỹ đã được khóa an toàn."
    >
      <SellerShipmentView txId={id} />
    </AppShell>
  );
}
