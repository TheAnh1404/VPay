"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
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

export function RegisterClient() {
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
      <CardContent className="space-y-5 p-6 sm:p-8">
        <div className="space-y-2">
          <Badge variant="emerald">Không cần đăng ký email / mật khẩu</Badge>
          <h2 className="text-2xl font-bold tracking-tight text-vpay-ink">
            Bắt đầu nhanh với ví Varial
          </h2>
          <p className="text-sm leading-relaxed text-vpay-muted">
            Tài khoản VPay được định danh trực tiếp theo địa chỉ ví Stellar
            Testnet của bạn qua chữ ký SEP-53 — không cần tạo tài khoản riêng.
          </p>
        </div>

        <div className="space-y-2.5 rounded-xl border border-border bg-surface-low p-4 text-xs text-vpay-ink">
          {[
            "Cài đặt tiện ích Varial (Freighter) trên trình duyệt.",
            "Chọn mạng Stellar Testnet và nạp XLM thử nghiệm từ Friendbot nếu cần.",
            "Bấm Kết nối Varial để tạo phiên làm việc tức thì.",
          ].map((item) => (
            <div key={item} className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
              <span>{item}</span>
            </div>
          ))}
        </div>

        {errorMsg && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{errorMsg}</AlertDescription>
          </Alert>
        )}

        <Button
          type="button"
          variant="accent"
          size="lg"
          className="w-full"
          disabled={busy}
          onClick={handleConnect}
        >
          {busy ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang kết nối Varial...
            </>
          ) : (
            <>
              <WalletCards className="h-4 w-4" />
              Kết nối Varial ngay
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>

        <div className="flex items-center justify-between border-t border-border pt-4 text-xs text-vpay-muted">
          <Link href={VPAY_ROUTES.LOGIN} className="font-semibold text-vpay-ink hover:underline">
            Về trang Đăng nhập
          </Link>
          <Link
            href={VPAY_ROUTES.ONBOARDING}
            className="inline-flex items-center gap-1 font-semibold text-vpay-emerald hover:underline"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Hướng dẫn Testnet
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
