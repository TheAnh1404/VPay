import { AppShell } from "@/components/layout/AppShell";
import { UnifiedTransactionsView } from "@/components/features/transactions/UnifiedTransactionsView";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>;
}) {
  const { role } = await searchParams;
  return (
    <AppShell
      defaultRole={role === "selling" ? "SELLER" : "BUYER"}
      pageTitle="Giao dịch của bạn"
      pageSubtitle="Lọc theo vai trò Mua / Bán, 15 trạng thái Soroban, khoảng thời gian và mã giao dịch."
    >
      <UnifiedTransactionsView initialRole={role} />
    </AppShell>
  );
}
