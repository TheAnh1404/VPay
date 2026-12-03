import { AppShell } from "@/components/layout/AppShell";
import { ReturnSubmitView } from "@/components/features/returns/ReturnSubmitView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Khai báo vận đơn hoàn trả"
      pageSubtitle="Gửi mã vận đơn chiều hoàn cho Người bán trong giai đoạn ReturnRequired"
    >
      <ReturnSubmitView disputeId={decodeURIComponent(id)} />
    </AppShell>
  );
}
