import { AppShell } from "@/components/layout/AppShell";
import { JuryHubView } from "@/components/features/jury/JuryHubView";

export default function Page() {
  return (
    <AppShell
      pageTitle="Bảng tin Khiếu nại Cộng đồng"
      pageSubtitle="Theo dõi hồ sơ tranh chấp minh bạch và Hội đồng 9 thẩm phán"
    >
      <JuryHubView />
    </AppShell>
  );
}
