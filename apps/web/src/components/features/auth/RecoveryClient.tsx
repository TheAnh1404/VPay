"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { usePublicIdentity } from "@/components/live/session";
import { VPAY_ROUTES } from "@/lib/routes";
import { STELLAR_TESTNET_PASSPHRASE } from "@/services/stellar.service";

function resolveSafeNext(raw: string | null): string {
  if (!raw) return VPAY_ROUTES.APP_DASHBOARD;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return VPAY_ROUTES.APP_DASHBOARD;
  }
  return trimmed;
}

export function RecoveryClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = resolveSafeNext(searchParams.get("next"));
  const { user, connect } = usePublicIdentity();

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      router.replace(nextPath);
    }
  }, [user, router, nextPath]);

  const handleReconnect = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const signedIn = await connect();
      if (signedIn) {
        router.replace(nextPath);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Không kết nối được ví Varial trên Stellar Testnet."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="rounded-2xl border-border bg-surface-lowest shadow-elevated">
      <CardContent className="space-y-6 p-6 sm:p-8">
        <div className="space-y-2 border-b border-border pb-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="emerald">
              <ShieldCheck className="h-3.5 w-3.5" />
              Khôi phục quyền truy cập ví
            </Badge>
            <Badge variant="outline">Non-custodial SEP-53</Badge>
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-vpay-ink">
            Khôi phục cùng địa chỉ ví Stellar
          </h2>
          <p className="text-sm leading-relaxed text-vpay-muted">
            Toàn bộ giao dịch ký quỹ của bạn gắn với địa chỉ ví công khai trên
            Stellar Testnet. Chỉ cần khôi phục ví trong Varial và ký lại thông
            điệp SEP-53 để mở lại hồ sơ.
          </p>
        </div>

        <Alert variant="info">
          <KeyRound className="h-4 w-4" />
          <AlertTitle>Không nhập cụm từ khôi phục vào website</AlertTitle>
          <AlertDescription className="text-xs leading-relaxed">
            Chỉ nhập cụm từ bí mật hoặc phương thức sao lưu ngay trong ứng dụng
            / tiện ích ví Varial (Freighter). VPay chỉ xác thực bằng chữ ký
            SEP-53.
          </AlertDescription>
        </Alert>

        <ol className="space-y-3 text-sm text-vpay-ink">
          {[
            {
              title: "1. Khôi phục ví trong Varial (Freighter)",
              desc: "Mở tiện ích Varial trên trình duyệt hoặc thiết bị mới và khôi phục đúng địa chỉ ví G... đã dùng giao dịch.",
            },
            {
              title: "2. Chuyển sang mạng Stellar Testnet",
              desc: `Kiểm tra phần cài đặt mạng của Varial đang chọn "${STELLAR_TESTNET_PASSPHRASE}".`,
            },
            {
              title: "3. Ký lại thông điệp xác thực SEP-53",
              desc: "Bấm nút bên dưới để ký thách thức đăng nhập mới. Phiên cũ (nếu còn) vẫn an toàn và có thể thu hồi trong Cài đặt.",
            },
          ].map((step) => (
            <li
              key={step.title}
              className="rounded-xl border border-border bg-surface-low/60 p-4"
            >
              <p className="font-semibold text-vpay-ink">{step.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-vpay-muted">
                {step.desc}
              </p>
            </li>
          ))}
        </ol>

        {errorMsg && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{errorMsg}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-3 pt-1">
          <Button
            type="button"
            variant="accent"
            size="lg"
            className="w-full"
            disabled={busy}
            onClick={handleReconnect}
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang xác thực chữ ký Varial...
              </>
            ) : (
              <>
                <WalletCards className="h-4 w-4" />
                Kết nối lại ví Varial ngay
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>

          <div className="flex items-center justify-between text-xs text-vpay-muted">
            <Link
              href={VPAY_ROUTES.LOGIN}
              className="font-semibold text-vpay-ink hover:text-vpay-emerald hover:underline"
            >
              Quay lại trang Đăng nhập
            </Link>
            <Link
              href={VPAY_ROUTES.HELP}
              className="font-semibold text-vpay-emerald hover:underline"
            >
              Xem thêm hướng dẫn
            </Link>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
