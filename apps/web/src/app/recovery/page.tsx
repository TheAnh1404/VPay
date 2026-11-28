import { Suspense } from "react";
import { AuthSplitShell } from "@/components/features/auth/AuthSplitShell";
import { RecoveryClient } from "@/components/features/auth/RecoveryClient";

export default function Page() {
  return (
    <AuthSplitShell
      badgeText="Khôi phục ví Stellar • Non-custodial"
      asideTitle="Khôi phục truy cập chỉ bằng đúng địa chỉ ví của bạn."
      asideDescription="VPay không lưu khóa bí mật hay mật khẩu. Khôi phục ví trong Varial và ký lại SEP-53 để mở lại mọi đơn ký quỹ."
    >
      <Suspense fallback={null}>
        <RecoveryClient />
      </Suspense>
    </AuthSplitShell>
  );
}
