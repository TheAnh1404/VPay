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
      pageTitle="Hậu kiểm & Xác nhận giải ngân"
      pageSubtitle="Đối chiếu hàng hóa với cam kết trước khi hết hạn hậu kiểm hoặc mở khiếu nại."
    >
      <InspectionClient txId={id} />
    </AppShell>
  );
}
