import { ArbitrationShell } from "@/components/layout/ArbitrationShell";
import { NotificationsClient } from "@/app/app/notifications/NotificationsClient";

export default function ArbitrationNotificationsPage() {
  return (
    <ArbitrationShell
      pageTitle="Thông báo Trọng tài"
      pageSubtitle="Theo dõi hồ sơ phân xử được giao, chứng cứ mới và phản hồi từ các bên."
    >
      <NotificationsClient hideSettingsLink />
    </ArbitrationShell>
  );
}
