import { AppShell } from "@/components/layout/AppShell";
import { FinanceVerifyView } from "@/components/features/finance/FinanceVerifyView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell
      pageTitle="Xác minh sổ cái Stellar Testnet"
      pageSubtitle="Kiểm tra Contract ID, Terms Hash và sự kiện Soroban on-chain (Zero-PII)."
    >
      <FinanceVerifyView financeId={id} />
    </AppShell>
  );
}
