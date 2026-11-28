import { AppShell } from "@/components/layout/AppShell";
import { ReturnRequestView } from "@/components/features/returns/ReturnRequestView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Lộ trình hoàn trả hàng hóa"
      pageSubtitle="Chính sách hoàn trả, thời hạn và tình trạng vận chuyển ngược"
    >
      <ReturnRequestView disputeId={decodeURIComponent(id)} />
    </AppShell>
  );
}
