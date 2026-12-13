import { AdminShell } from "@/components/layout/AdminShell";
import { AdminLogsView } from "@/components/features/admin/AdminLogsView";

export default function Page() {
  return (
    <AdminShell
      pageTitle="Nhật ký kiểm toán (Audit Log)"
      pageSubtitle="500 sự kiện hệ thống gần nhất bao gồm phạm vi các bên giao dịch và nhân sự vận hành"
    >
      <AdminLogsView />
    </AdminShell>
  );
}
