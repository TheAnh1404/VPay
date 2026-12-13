import { AppShell } from "@/components/layout/AppShell";
import { JuryCaseView } from "@/components/features/jury/JuryCaseView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Hồ sơ Hội đồng Cộng đồng"
      pageSubtitle="Phòng xử án bỏ phiếu kín & theo dõi tiến độ giải quyết khiếu nại"
    >
      <JuryCaseView caseId={decodeURIComponent(id)} />
    </AppShell>
  );
}
