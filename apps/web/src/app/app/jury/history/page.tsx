import { AppShell } from "@/components/layout/AppShell";
import { JuryHistoryView } from "@/components/features/jury/JuryHistoryView";

export default function Page() {
  return (
    <AppShell
      pageTitle="Lịch sử phán quyết & Uy tín Thẩm phán"
      pageSubtitle="Theo dõi thù lao xử lý, thưởng đồng thuận và điểm uy tín cá nhân"
    >
      <JuryHistoryView />
    </AppShell>
  );
}
