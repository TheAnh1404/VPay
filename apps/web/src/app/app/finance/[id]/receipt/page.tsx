import { AppShell } from "@/components/layout/AppShell";
import { FinanceReceiptView } from "@/components/features/finance/FinanceReceiptView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Biên nhận ký quỹ Stellar"
      pageSubtitle="Bản in chứng từ điện tử và tải xuống tệp đối soát giao dịch."
    >
      <FinanceReceiptView financeId={id} />
    </AppShell>
  );
}
