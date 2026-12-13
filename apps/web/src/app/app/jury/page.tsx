import { AppShell } from "@/components/layout/AppShell";
import { JuryHubView } from "@/components/features/jury/JuryHubView";

export default function Page() {
  return (
    <AppShell
      pageTitle="Hội đồng Cộng đồng"
      pageSubtitle="Bảng tin khiếu nại minh bạch và trung tâm xét xử bỏ phiếu kín (9 thành viên)"
    >
      <JuryHubView />
    </AppShell>
  );
}
