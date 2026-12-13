import { AdminShell } from "@/components/layout/AdminShell";
import { SupportRequestsView } from "@/components/features/support/SupportRequestsView";

export default function Page() {
  return (
    <AdminShell
      pageTitle="Hỗ trợ khách hàng"
      pageSubtitle="Tiếp nhận, phản hồi và cập nhật tiến độ xử lý các yêu cầu hỗ trợ từ người dùng"
    >
      <SupportRequestsView staff />
    </AdminShell>
  );
}
