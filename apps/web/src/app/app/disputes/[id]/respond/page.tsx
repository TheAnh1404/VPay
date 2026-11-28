import { AppShell } from "@/components/layout/AppShell";
import { SellerRespondView } from "@/components/features/returns/SellerRespondView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Phản hồi hồ sơ tranh chấp"
      pageSubtitle="Gửi giải trình chính thức và phản hồi yêu cầu bổ sung của Trọng tài"
    >
      <SellerRespondView disputeId={decodeURIComponent(id)} />
    </AppShell>
  );
}
