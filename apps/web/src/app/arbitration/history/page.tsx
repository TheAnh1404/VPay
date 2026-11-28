import { ArbitrationShell } from "@/components/layout/ArbitrationShell";
import { ArbitrationHistoryView } from "@/components/features/arb-ops/ArbitrationHistoryView";

export default function Page() {
  return (
    <ArbitrationShell
      pageTitle="Lịch sử phán quyết"
      pageSubtitle="Các hồ sơ phân xử đã hoàn tất tất toán trên Stellar Testnet"
    >
      <ArbitrationHistoryView />
    </ArbitrationShell>
  );
}
