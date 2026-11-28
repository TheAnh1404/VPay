import { AppShell } from "@/components/layout/AppShell";
import { SellerInviteShare } from "@/components/features/seller/SellerInviteShare";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const [{ id }, { token }] = await Promise.all([params, searchParams]);
  return (
    <AppShell
      defaultRole="SELLER"
      pageTitle="Chia sẻ lời mời giao dịch"
      pageSubtitle="Gửi liên kết hoặc mã QR để người mua xem điều khoản và nạp XLM ký quỹ."
    >
      <SellerInviteShare txId={id} initialToken={token} />
    </AppShell>
  );
}
