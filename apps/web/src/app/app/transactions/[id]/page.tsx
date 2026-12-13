import { AppShell } from "@/components/layout/AppShell";
import { TransactionDetailView } from "@/components/features/transactions/TransactionDetailView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Chi tiết giao dịch ký quỹ"
      pageSubtitle="Theo dõi trạng thái giao dịch, vận chuyển, bằng chứng SHA-256 và biên nhận."
    >
      <TransactionDetailView key={id} txId={id} />
    </AppShell>
  );
}
