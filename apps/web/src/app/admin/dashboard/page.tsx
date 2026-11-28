import { AdminShell } from "@/components/layout/AdminShell";
import { AdminDashboardView } from "@/components/features/admin/AdminDashboardView";

export default function Page() {
  return (
    <AdminShell
      pageTitle="Tổng quan vận hành VPay"
      pageSubtitle="Giám sát trạng thái hợp đồng Soroban, vận chuyển mô phỏng và cảnh báo đối soát"
    >
      <AdminDashboardView />
    </AdminShell>
  );
}
