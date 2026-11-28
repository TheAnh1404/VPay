import { ArbitrationShell } from "@/components/layout/ArbitrationShell";
import { ArbitrationDashboardView } from "@/components/features/arb-ops/ArbitrationDashboardView";

export default function Page() {
  return (
    <ArbitrationShell
      pageTitle="Tổng quan Trọng tài"
      pageSubtitle="Điều phối hồ sơ tranh chấp được phân công trên Stellar Soroban"
    >
      <ArbitrationDashboardView />
    </ArbitrationShell>
  );
}
