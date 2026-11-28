import { AdminShell } from "@/components/layout/AdminShell";
import { AdminUsersView } from "@/components/features/admin/AdminUsersView";

export default function Page() {
  return (
    <AdminShell
      pageTitle="Quản lý người dùng & Quyền hạn"
      pageSubtitle="Cấp hoặc thu hồi quyền Trọng tài (resolver) và kiểm soát trạng thái tài khoản"
    >
      <AdminUsersView />
    </AdminShell>
  );
}
