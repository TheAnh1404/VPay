import { AppShell } from "@/components/layout/AppShell";
import { ReturnInspectView } from "@/components/features/returns/ReturnInspectView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Kiểm tra hàng hoàn trả"
      pageSubtitle="Người bán xác nhận nhận lại hàng hoàn hoặc mở khiếu nại thứ cấp"
    >
      <ReturnInspectView disputeId={decodeURIComponent(id)} />
    </AppShell>
  );
}
