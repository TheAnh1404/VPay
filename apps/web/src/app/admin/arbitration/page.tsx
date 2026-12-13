import { AdminShell } from "@/components/layout/AdminShell";
import { AdminDealsView } from "@/components/features/admin/AdminDealsView";

export default function Page() {
  return (
    <AdminShell
      pageTitle="Phân công Trọng tài viên"
      pageSubtitle="Gán Trọng tài viên xử lý các hồ sơ Khiếu nại và Khiếu nại hàng hoàn"
    >
      <AdminDealsView mode="arbitration" />
    </AdminShell>
  );
}
