import { AuthSplitShell } from "@/components/features/auth/AuthSplitShell";
import { RegisterClient } from "@/components/features/auth/RegisterClient";

export default function Page() {
  return (
    <AuthSplitShell
      badgeText="Định danh ví Stellar • Không cần mật khẩu"
      asideTitle="Chỉ cần ví Varial trên Stellar Testnet."
      asideDescription="VPay tự động nhận diện hồ sơ người mua/người bán gắn với địa chỉ ví công khai G... thông qua chữ ký SEP-53."
    >
      <RegisterClient />
    </AuthSplitShell>
  );
}
