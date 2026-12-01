import { AppShell } from "@/components/layout/AppShell";
import { DisputeCenterView } from "@/components/features/returns/DisputeCenterView";

export default function Page() {
  return (
    <AppShell
      pageTitle="Trung tâm Khiếu nại & Hoàn hàng"
      pageSubtitle="Theo dõi tranh chấp, chứng cứ SHA-256 và quy trình hoàn trả ký quỹ"
    >
      <DisputeCenterView />
    </AppShell>
  );
}
