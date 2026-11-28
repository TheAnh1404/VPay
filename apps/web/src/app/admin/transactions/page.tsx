import { AdminShell } from "@/components/layout/AdminShell";
import { AdminDealsView } from "@/components/features/admin/AdminDealsView";

export default function Page() {
  return (
    <AdminShell
      pageTitle="Giao dịch toàn hệ thống"
      pageSubtitle="Danh sách giao dịch ký quỹ XLM và trạng thái đồng bộ Stellar"
    >
      <AdminDealsView mode="transactions" />
    </AdminShell>
  );
}
