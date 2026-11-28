import { AppShell } from "@/components/layout/AppShell";
import { NotificationsClient } from "./NotificationsClient";

export default function Page() {
  return (
    <AppShell
      pageTitle="Thông báo"
      pageSubtitle="Cập nhật mới nhất từ các giao dịch ký quỹ và vận chuyển của bạn."
    >
      <NotificationsClient />
    </AppShell>
  );
}
