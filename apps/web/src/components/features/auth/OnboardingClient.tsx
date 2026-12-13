"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Globe,
  Loader2,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { TechDetails } from "@/components/shared/TechDetails";
import { usePublicIdentity } from "@/components/live/session";
import { truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { STELLAR_TESTNET_PASSPHRASE } from "@/services/stellar.service";

export function OnboardingClient() {
  const router = useRouter();
  const { user, connect } = usePublicIdentity();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isEmailUser = Boolean(user?.email);
  const linkedWallets = user?.wallets ?? [];

  // Only wallet-only accounts already have their primary wallet connected.
  // Email users may visit /onboarding specifically to link a Varial wallet.
  useEffect(() => {
    if (user && !user.email) {
      router.replace(VPAY_ROUTES.APP_DASHBOARD);
    }
  }, [user, router]);

  const handleConnect = async () => {
    setErrorMsg(null);
    setNotice(null);
    setBusy(true);
    try {
      const addr = await connect();
      if (isEmailUser) {
        setNotice(
          `Đã liên kết ví Varial ${truncateMiddle(addr, 6, 4)} vào tài khoản Email của bạn.`
        );
      } else if (addr) {
        router.replace(VPAY_ROUTES.APP_DASHBOARD);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Chưa kết nối được ví Varial."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="rounded-xl border-border bg-surface-lowest shadow-elevated">
      <CardContent className="space-y-6 p-6 sm:p-8">
        <div className="space-y-2 border-b border-border pb-5">
          <Badge variant="emerald">Thiết lập ví Varial • Testnet</Badge>
          <h1 className="text-2xl font-bold tracking-tight text-vpay-ink">
            {isEmailUser
              ? "Liên kết ví Varial với tài khoản Email"
              : "Chuẩn bị ví trước khi giao dịch USDC"}
          </h1>
          <p className="text-sm text-vpay-muted">
            {isEmailUser
              ? "Tài khoản Email có thể liên kết một hoặc nhiều ví Varial để ký nạp hoặc nhận giải ngân USDC."
              : "Một ví Varial duy nhất dùng được cho cả vai trò Người mua và Người bán trên VPay."}
          </p>
        </div>

        {isEmailUser && (
          <div className="space-y-2 rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/10 p-4 text-xs">
            <p className="font-semibold text-vpay-emerald-deep">
              Đang đăng nhập: {user?.email}
            </p>
            {linkedWallets.length > 0 ? (
              <div className="space-y-1 text-vpay-ink">
                <p className="text-vpay-muted">Ví đã liên kết ({linkedWallets.length}):</p>
                <div className="flex flex-wrap gap-1.5">
                  {linkedWallets.map((addr) => (
                    <Badge key={addr} variant="outline" className="font-mono-tabular">
                      {truncateMiddle(addr, 6, 4)}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-vpay-muted">
                Bạn chưa liên kết ví Varial nào. Hãy kết nối bên dưới để sẵn sàng ký giao dịch.
              </p>
            )}
          </div>
        )}

        <div className="space-y-3">
          <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-low p-4">
            <WalletCards className="mt-0.5 h-5 w-5 shrink-0 text-vpay-emerald" />
            <div>
              <p className="text-sm font-semibold text-vpay-ink">
                1. Mở tiện ích Varial (Freighter)
              </p>
              <p className="mt-1 text-xs leading-relaxed text-vpay-muted">
                Cài đặt tiện ích trình duyệt và tạo hoặc mở khóa tài khoản Stellar của bạn.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-low p-4">
            <Globe className="mt-0.5 h-5 w-5 shrink-0 text-vpay-emerald" />
            <div>
              <p className="text-sm font-semibold text-vpay-ink">
                2. Chọn mạng Testnet &amp; Chuẩn bị XLM phí mạng
              </p>
              <p className="mt-1 text-xs leading-relaxed text-vpay-muted">
                Chuyển ví sang Stellar Testnet, nhận XLM thử nghiệm miễn phí để trả phí mạng (~0,1 XLM/lệnh) và dự trữ tối thiểu 0,5 XLM hoàn lại được khi bật nhận USDC.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-low p-4">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-vpay-emerald" />
            <div>
              <p className="text-sm font-semibold text-vpay-ink">
                3. Ký xác nhận quyền sở hữu ví
              </p>
              <p className="mt-1 text-xs leading-relaxed text-vpay-muted">
                Thao tác ký xác nhận không tốn phí mạng và không lộ khóa bí mật. Sau khi liên kết, bạn có thể tạo giao dịch hoặc tham gia lời mời ngay.
              </p>
            </div>
          </div>
        </div>

        <TechDetails summary="Chi tiết kỹ thuật mạng Stellar Testnet">
          Mạng: <code className="font-mono-tabular">{STELLAR_TESTNET_PASSPHRASE}</code>. Xác thực ví sử dụng chữ ký thông điệp SEP-53 (Ed25519).
        </TechDetails>

        {notice && (
          <Alert variant="emerald">
            <CheckCircle2 className="h-4 w-4" />
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        )}

        {errorMsg && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{errorMsg}</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <Button
            type="button"
            variant="accent"
            size="lg"
            className="flex-1"
            disabled={busy}
            onClick={handleConnect}
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang kết nối...
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" />
                {isEmailUser ? "Liên kết ví Varial" : "Kết nối Varial ngay"}
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>
          {isEmailUser ? (
            <Button variant="outline" size="lg" asChild>
              <Link href={VPAY_ROUTES.APP_DASHBOARD}>Vào Bảng điều khiển</Link>
            </Button>
          ) : (
            <Button variant="outline" size="lg" asChild>
              <Link href={VPAY_ROUTES.JOIN_ROOT}>Tôi có mã mời</Link>
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
