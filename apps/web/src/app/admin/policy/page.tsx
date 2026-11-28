import { AdminShell } from "@/components/layout/AdminShell";
import { AdminPolicyView } from "@/components/features/admin/AdminPolicyView";

export default function Page() {
  return (
    <AdminShell
      pageTitle="Chính sách thời hạn hệ thống"
      pageSubtitle="Ban hành các mốc thời gian mặc định (giữ chỗ, lời mời, giao hàng, hậu kiểm, hoàn hàng)"
    >
      <AdminPolicyView />
    </AdminShell>
  );
}
