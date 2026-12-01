import { ArbitrationShell } from "@/components/layout/ArbitrationShell";
import { ArbitrationPrepareView } from "@/components/features/arb-ops/ArbitrationPrepareView";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <ArbitrationShell
      pageTitle="Chuẩn bị phương án phân bổ"
      pageSubtitle="Tính toán tỷ lệ phân bổ ký quỹ và lưu dự thảo kết luận (DraftDecision)"
    >
      <ArbitrationPrepareView caseId={decodeURIComponent(id)} />
    </ArbitrationShell>
  );
}
