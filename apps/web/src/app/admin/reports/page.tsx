import { AdminShell } from "@/components/layout/AdminShell";
import { TransactionReportView } from "@/components/features/finance/TransactionReportView";

export default function Page() {
  return <AdminShell pageTitle="Báo cáo vận hành"><TransactionReportView staff /></AdminShell>;
}
