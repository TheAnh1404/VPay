"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { usePublicIdentity } from "@/components/live/session";
import { truncateMiddle } from "@/lib/formatters";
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

export function LoginClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = resolveSafeNext(searchParams.get("next"));
  const { user, error: sessionError, load, connect } = usePublicIdentity();

  const [busy, setBusy] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      router.replace(nextPath);
    }
  }, [user, router, nextPath]);

  const handleConnect = async () => {
    setConnectError(null);
    setBusy(true);
    try {
      const signedInUser = await connect();
      if (signedInUser) {
        router.replace(nextPath);
      }
    } catch (err) {
      setConnectError(
        err instanceof Error
          ? err.message
          : "Không thể kết nối ví Varial. Kiểm tra mạng Stellar Testnet."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="rounded-2xl border-border bg-surface-lowest shadow-elevated">
      <CardContent className="space-y-6 p-6 sm:p-8">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="emerald">Stellar Testnet</Badge>
            <Badge variant="outline" className="font-mono-tabular text-[11px]">
              SEP-53 Signature
            </Badge>
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-vpay-ink">
            Đăng nhập bằng ví Varial
          </h2>
          <p className="text-sm leading-relaxed text-vpay-muted">
            Mở tiện ích Varial (Freighter), chọn mạng Stellar Testnet và ký
            thông điệp SEP-53 để xác thực địa chỉ ví của bạn.
          </p>
        </div>

        {(connectError || sessionError) && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Chưa thể xác thực ví</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>{connectError || sessionError}</p>
              {sessionError && (
                <button
                  type="button"
                  onClick={() => void load()}
                  className="inline-flex items-center gap-1 text-xs font-semibold underline"
                >
                  <RefreshCw className="h-3 w-3" />
                  Kiểm tra lại phiên
                </button>
              )}
            </AlertDescription>
          </Alert>
        )}

        {user ? (
          <Alert variant="emerald">
            <CheckCircle2 className="h-4 w-4" />
            <AlertDescription>
              Đã đăng nhập ví{" "}
              <strong className="font-mono-tabular">
                {truncateMiddle(user.address, 6, 4)}
              </strong>
              . Đang chuyển hướng...
            </AlertDescription>
          </Alert>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2.5 rounded-xl border border-border bg-surface-low p-4 text-xs text-vpay-muted">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-vpay-ink">Mạng yêu cầu</span>
                <code className="font-mono-tabular rounded bg-surface-lowest px-2 py-0.5 text-[11px] font-semibold text-vpay-emerald-deep">
                  {STELLAR_TESTNET_PASSPHRASE}
                </code>
              </div>
              <p className="leading-relaxed">
                Ký thông điệp SEP-53 là miễn phí (không phát sinh giao dịch
                on-chain và không tốn XLM).
              </p>
            </div>

            <Button
              type="button"
              variant="accent"
              size="lg"
              className="w-full"
              disabled={busy || user === undefined}
              onClick={handleConnect}
            >
              {busy || user === undefined ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {user === undefined
                    ? "Đang kiểm tra phiên..."
                    : "Đang chờ chữ ký Varial..."}
                </>
              ) : (
                <>
                  <WalletCards className="h-4 w-4" />
                  Kết nối Varial &amp; Ký SEP-53
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-xs text-vpay-muted">
          <Link
            href={VPAY_ROUTES.RECOVERY}
            className="font-semibold text-vpay-emerald hover:underline"
          >
            Trợ giúp khôi phục ví
          </Link>
          <Link
            href={VPAY_ROUTES.ONBOARDING}
            className="inline-flex items-center gap-1 font-semibold text-vpay-ink hover:text-vpay-emerald"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Hướng dẫn cài đặt Varial
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
