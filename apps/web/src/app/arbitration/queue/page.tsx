import { ArbitrationShell } from "@/components/layout/ArbitrationShell";
import { ArbitrationQueueView } from "@/components/features/arbitration/ArbitrationQueueView";

export default function Page() {
  return (
    <ArbitrationShell
      pageTitle="Hàng đợi phân xử"
      pageSubtitle="Ưu tiên xử lý các hồ sơ sắp đến hạn rà soát"
    >
      <ArbitrationQueueView />
    </ArbitrationShell>
  );
}
