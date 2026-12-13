import { AppShell } from "@/components/layout/AppShell";
import { OpenDisputeView } from "@/components/features/disputes/OpenDisputeView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Mở khiếu nại giao dịch"
      pageSubtitle="Khóa giải ngân ký quỹ và chuyển hồ sơ cho Trọng tài viên xem xét"
    >
      <OpenDisputeView txId={decodeURIComponent(id)} />
    </AppShell>
  );
}
