import { AppShell } from "@/components/layout/AppShell";
import { SecurityClient } from "./SecurityClient";

export default function Page() {
  return (
    <AppShell
      pageTitle="Bảo mật & Phiên đăng nhập"
      pageSubtitle="Làm mới xác thực SEP-53 (10 phút) và thu hồi phiên đăng nhập trên các thiết bị."
    >
      <SecurityClient />
    </AppShell>
  );
}
