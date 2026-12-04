import { AppShell } from "@/components/layout/AppShell";
import { TransactionReportView } from "@/components/features/finance/TransactionReportView";

export default function Page() {
  return <AppShell pageTitle="Báo cáo bán hàng" defaultRole="SELLER"><TransactionReportView /></AppShell>;
}
