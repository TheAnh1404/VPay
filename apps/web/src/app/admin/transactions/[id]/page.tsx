import { AdminShell } from "@/components/layout/AdminShell";
import { AdminTransactionDetailView } from "@/components/features/admin/AdminTransactionDetailView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AdminShell
      pageTitle="Chi tiết vận hành giao dịch"
      pageSubtitle="Đối soát Soroban, phân công Trọng tài viên và nhật ký staff"
    >
      <AdminTransactionDetailView dealId={decodeURIComponent(id)} />
    </AdminShell>
  );
}
