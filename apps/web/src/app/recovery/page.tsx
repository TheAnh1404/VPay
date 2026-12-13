import { Suspense } from "react";
import { AuthSplitShell } from "@/components/features/auth/AuthSplitShell";
import { RecoveryClient } from "@/components/features/auth/RecoveryClient";

export default function Page() {
  return (
    <AuthSplitShell
      badgeText="Khôi phục ví Stellar • Non-custodial"
      asideTitle="Khôi phục truy cập chỉ bằng đúng địa chỉ ví của bạn."
      asideDescription="Khôi phục ví trong Varial và ký xác nhận lại để mở khóa các giao dịch gắn với ví đó."
    >
      <Suspense fallback={null}>
        <RecoveryClient />
      </Suspense>
    </AuthSplitShell>
  );
}
