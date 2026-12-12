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
import { usePublicIdentity } from "@/components/live/session";
import { VPAY_ROUTES } from "@/lib/routes";
import { STELLAR_TESTNET_PASSPHRASE } from "@/services/stellar.service";

export function OnboardingClient() {
  const router = useRouter();
  const { user, connect } = usePublicIdentity();
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user) router.replace(VPAY_ROUTES.APP_DASHBOARD);
  }, [user, router]);

  const handleConnect = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const signedIn = await connect();
      if (signedIn) router.replace(VPAY_ROUTES.APP_DASHBOARD);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Chưa kết nối được ví Varial"
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="rounded-2xl border-border bg-surface-lowest shadow-elevated">
      <CardContent className="space-y-6 p-6 sm:p-8">
        <div className="space-y-2 border-b border-border pb-5">
          <Badge variant="emerald">Thiết lập ví Varial × Testnet</Badge>
          <h2 className="text-2xl font-bold tracking-tight text-vpay-ink">
            Chuẩn bị ví trước khi giao dịch USDC / XLM
          </h2>
          <p className="text-sm text-vpay-muted">
            Một ví Varial duy nhất dùng được cho cả vai trò Người mua và Người
            bán trên VPay.
          </p>
        </div>

        <div className="space-y-3">
          <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-low p-4">
            <WalletCards className="mt-0.5 h-5 w-5 shrink-0 text-vpay-emerald" />
            <div>
              <p className="text-sm font-semibold text-vpay-ink">
                1. Mở tiện ích Varial (Freighter)
              </p>
              <p className="mt-1 text-xs leading-relaxed text-vpay-muted">
                Cài đặt tiện ích trình duyệt và tạo hoặc mở khóa tài khoản Stellar
                của bạn.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-low p-4">
            <Globe className="mt-0.5 h-5 w-5 shrink-0 text-vpay-emerald" />
            <div>
              <p className="text-sm font-semibold text-vpay-ink">
                2. Chọn mạng Testnet &amp; Chuẩn bị XLM thử nghiệm
              </p>
              <p className="mt-1 text-xs leading-relaxed text-vpay-muted">
                Chọn mạng{" "}
                <code className="font-mono-tabular font-semibold text-vpay-ink">
                  {STELLAR_TESTNET_PASSPHRASE}
                </code>{" "}
                và cấp XLM Testnet qua Friendbot để ký khóa quỹ Soroban.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-low p-4">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-vpay-emerald" />
            <div>
              <p className="text-sm font-semibold text-vpay-ink">
                3. Ký thách thức SEP-53 để vào Bảng điều khiển
              </p>
              <p className="mt-1 text-xs leading-relaxed text-vpay-muted">
                Bạn có thể đặt tên hiển thị, tạo giao dịch ký quỹ hoặc dán mã
                mời mua hàng ngay sau khi kết nối.
              </p>
            </div>
          </div>
        </div>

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
                Kết nối Varial ngay
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>
          <Button variant="outline" size="lg" asChild>
            <Link href={VPAY_ROUTES.JOIN_ROOT}>Tôi có mã mời</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
