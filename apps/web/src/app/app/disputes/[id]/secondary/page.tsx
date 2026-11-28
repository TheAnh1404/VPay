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
      pageTitle="Tái phân xử hàng hoàn (ReturnDisputed)"
      pageSubtitle="Theo dõi bằng chứng, giải trình và phán quyết cuối cùng cho kiện hoàn"
    >
      <SecondaryDisputeView disputeId={decodeURIComponent(id)} />
    </AppShell>
  );
}
