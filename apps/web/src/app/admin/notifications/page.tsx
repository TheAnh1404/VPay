import { AdminShell } from "@/components/layout/AdminShell";
import { AdminNotificationsClient } from "@/components/features/notifications/AdminNotificationsClient";

export default function AdminNotificationsPage() {
  return (
    <AdminShell
      pageTitle="Thông báo & Gửi tin hệ thống"
      pageSubtitle="Theo dõi cảnh báo vận hành, phát thông báo tới người dùng và kiểm tra hàng đợi Email Relay."
    >
      <AdminNotificationsClient />
    </AdminShell>
  );
}
