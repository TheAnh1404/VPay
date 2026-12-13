import { AppShell } from "@/components/layout/AppShell";
import { InspectionClient } from "./InspectionClient";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Hậu kiểm giao dịch"
      pageSubtitle="Đối chiếu hàng hóa với cam kết trong thời gian hậu kiểm."
    >
      <InspectionClient txId={id} />
    </AppShell>
  );
}
