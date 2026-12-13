import { authDestination } from "@/lib/routes";
import { AuthSplitShell } from "./AuthSplitShell";
import { LoginClient } from "./LoginClient";

export type AccountAccessPageProps = {
  searchParams: Promise<{ next?: string | string[] }>;
};

export async function AccountAccessPage({
  searchParams,
  registering = false,
}: AccountAccessPageProps & { registering?: boolean }) {
  const { next } = await searchParams;
  const destination = authDestination((Array.isArray(next) ? next[0] : next) ?? null);

  return (
    <AuthSplitShell
      badgeText={registering ? "Tạo tài khoản VPay" : "Đăng nhập VPay"}
      asideTitle={
        registering
          ? "Bắt đầu mua bán an toàn trong 1 phút."
          : "Một tài khoản để mua và bán an toàn trên VPay."
      }
      asideDescription="Đăng nhập bằng Email hoặc ví Varial. Tiền ký quỹ được khóa minh bạch và chỉ đến tay người bán khi bạn hài lòng."
    >
      <LoginClient destination={destination} registering={registering} />
    </AuthSplitShell>
  );
}
