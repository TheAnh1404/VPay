import { ArbitrationShell } from "@/components/layout/ArbitrationShell";
import { ArbitrationExecuteView } from "@/components/features/arb-ops/ArbitrationExecuteView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <ArbitrationShell
      pageTitle="Thực thi phán quyết Soroban"
      pageSubtitle="Ký giao dịch decide trực tiếp bằng ví Varial trên Stellar Testnet"
    >
      <ArbitrationExecuteView caseId={decodeURIComponent(id)} />
    </ArbitrationShell>
  );
}
