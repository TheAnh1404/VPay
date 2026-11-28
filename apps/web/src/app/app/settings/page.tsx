import { AppShell } from "@/components/layout/AppShell";
import { SettingsClient } from "./SettingsClient";

export default function Page() {
  return (
    <AppShell
      pageTitle="Cài đặt tài khoản"
      pageSubtitle="Quản lý tên hiển thị, thông tin ví Stellar và liên kết cài đặt bảo mật."
    >
      <SettingsClient />
    </AppShell>
  );
}
