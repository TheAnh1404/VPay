import { AppShell } from "@/components/layout/AppShell";
import { SecondaryDisputeView } from "@/components/features/returns/SecondaryDisputeView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Khiếu nại hàng hoàn"
      pageSubtitle="Theo dõi bằng chứng, giải trình và phán quyết cuối cùng cho kiện hàng hoàn"
    >
      <SecondaryDisputeView disputeId={decodeURIComponent(id)} />
    </AppShell>
  );
}
