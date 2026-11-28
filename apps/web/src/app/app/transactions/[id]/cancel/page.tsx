import { AppShell } from "@/components/layout/AppShell";
import { TransactionCancelView } from "@/components/features/transactions/TransactionCancelView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Hủy giao dịch & Sửa điều khoản"
      pageSubtitle="Hủy đơn trước ký quỹ, rời giữ chỗ, yêu cầu hủy sau ký quỹ hoặc cập nhật phiên bản điều khoản."
    >
      <TransactionCancelView txId={id} />
    </AppShell>
  );
}
