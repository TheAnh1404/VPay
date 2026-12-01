import { AppShell } from "@/components/layout/AppShell";
import { DisputeDecisionView } from "@/components/features/returns/DisputeDecisionView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Phán quyết của Trọng tài viên"
      pageSubtitle="Chi tiết phân bổ tài sản ký quỹ, căn cứ kết luận và bước thực thi tiếp theo"
    >
      <DisputeDecisionView disputeId={decodeURIComponent(id)} />
    </AppShell>
  );
}
