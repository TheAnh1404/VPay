import { AppShell } from "@/components/layout/AppShell";
import { EvidenceCenterView } from "@/components/features/returns/EvidenceCenterView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Trung tâm Bằng chứng"
      pageSubtitle="Tải lên và kiểm tra toàn vẹn bằng chứng SHA-256 (PNG, JPEG, PDF, WebM ≤ 5 MiB)"
    >
      <EvidenceCenterView disputeId={decodeURIComponent(id)} />
    </AppShell>
  );
}
