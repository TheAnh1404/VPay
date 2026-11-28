import { ArbitrationShell } from "@/components/layout/ArbitrationShell";
import { ArbitrationCaseView } from "@/components/features/arbitration/ArbitrationCaseView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <ArbitrationShell
      pageTitle="Thụ lý hồ sơ tranh chấp"
      pageSubtitle="Thẩm định chứng cứ SHA-256, ghi chú hồ sơ và chuẩn bị phán quyết Soroban"
    >
      <ArbitrationCaseView caseId={decodeURIComponent(id)} />
    </ArbitrationShell>
  );
}
