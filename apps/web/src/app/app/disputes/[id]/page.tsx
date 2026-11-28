import { AppShell } from "@/components/layout/AppShell";
import { DisputeDetailView } from "@/components/features/disputes/DisputeDetailView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Chi tiết hồ sơ khiếu nại"
      pageSubtitle="Theo dõi tiến trình phân xử, chứng cứ SHA-256 và sổ cái Stellar"
    >
      <DisputeDetailView disputeId={decodeURIComponent(id)} />
    </AppShell>
  );
}
