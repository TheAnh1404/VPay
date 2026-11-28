import { AdminShell } from "@/components/layout/AdminShell";
import { AdminDealsView } from "@/components/features/admin/AdminDealsView";

export default function Page() {
  return (
    <AdminShell
      pageTitle="Phân công Trọng tài viên"
      pageSubtitle="Gán người phân xử (assign) cho các hồ sơ Disputed và ReturnDisputed"
    >
      <AdminDealsView mode="arbitration" />
    </AdminShell>
  );
}
