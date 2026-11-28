import { AdminShell } from "@/components/layout/AdminShell";
import { AdminDealsView } from "@/components/features/admin/AdminDealsView";

export default function Page() {
  return (
    <AdminShell
      pageTitle="Đối soát Sổ cái Stellar"
      pageSubtitle="Các giao dịch đang chờ xác nhận hoặc đã ghi nhận trên hợp đồng Soroban"
    >
      <AdminDealsView mode="stellar" />
    </AdminShell>
  );
}
