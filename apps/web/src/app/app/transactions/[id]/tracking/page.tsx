import { AppShell } from "@/components/layout/AppShell";
import { TransactionTrackingView } from "@/components/features/transactions/TransactionTrackingView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Theo dõi vận chuyển"
      pageSubtitle="Trạng thái vận đơn chiều đi / hoàn trả và lịch sử sự kiện từ đơn vị vận chuyển."
    >
      <TransactionTrackingView txId={id} />
    </AppShell>
  );
}
