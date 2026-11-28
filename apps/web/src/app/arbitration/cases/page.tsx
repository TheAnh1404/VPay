import { ArbitrationShell } from "@/components/layout/ArbitrationShell";
import { ArbitrationCasesTableView } from "@/components/features/arb-ops/ArbitrationCasesTableView";

export default function Page() {
  return (
    <ArbitrationShell
      pageTitle="Hồ sơ được giao"
      pageSubtitle="Danh sách giao dịch tranh chấp đã phân công cho ví Trọng tài hiện tại"
    >
      <ArbitrationCasesTableView />
    </ArbitrationShell>
  );
}
