import { AdminShell } from "@/components/layout/AdminShell";
import { AdminReconciliationView } from "@/components/features/admin/AdminReconciliationView";

export default function Page() {
  return (
    <AdminShell
      pageTitle="Ngoại lệ & Đối soát"
      pageSubtitle="Giám sát và tiếp nhận xử lý các cảnh báo đối soát, quá hạn rà soát"
    >
      <AdminReconciliationView />
    </AdminShell>
  );
}
