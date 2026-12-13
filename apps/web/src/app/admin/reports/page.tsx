import { AdminShell } from "@/components/layout/AdminShell";
import { TransactionReportView } from "@/components/features/finance/TransactionReportView";

export default function Page() {
  return (
    <AdminShell
      pageTitle="Báo cáo vận hành"
      pageSubtitle="Thống kê sản lượng ký quỹ, tỷ lệ khiếu nại, thời gian quyết toán và xuất dữ liệu CSV"
    >
      <TransactionReportView staff />
    </AdminShell>
  );
}
