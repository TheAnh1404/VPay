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
import { TechDetails } from "@/components/shared/TechDetails";
import { usePublicIdentity } from "@/components/live/session";
import { truncateMiddle } from "@/lib/formatters";
import { authDestination, VPAY_ROUTES } from "@/lib/routes";
import { STELLAR_TESTNET_PASSPHRASE } from "@/services/stellar.service";

export function RecoveryClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = authDestination(searchParams.get("next"));
  const { user, connect } = usePublicIdentity();

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isEmailUser = Boolean(user?.email);
  const linkedWallets = user?.wallets ?? [];

  // Wallet-only users who are already authenticated can continue directly.
  // Email users may visit /recovery to re-link or add a recovered Varial wallet.
  useEffect(() => {
    if (user && !user.email) {
      router.replace(nextPath);
    }
  }, [user, router, nextPath]);

  const handleReconnect = async () => {
    setErrorMsg(null);
    setNotice(null);
    setBusy(true);
    try {
      const addr = await connect();
      if (isEmailUser) {
        setNotice(
          `Đã xác minh và liên kết lại ví ${truncateMiddle(addr, 6, 4)} vào tài khoản ${user?.email}.`
        );
      } else if (addr) {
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
    <Card className="rounded-xl border-border bg-surface-lowest shadow-elevated">
      <CardContent className="space-y-6 p-6 sm:p-8">
        <div className="space-y-2 border-b border-border pb-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="emerald">
              <ShieldCheck className="h-3.5 w-3.5" />
              Khôi phục quyền truy cập ví
            </Badge>
            <Badge variant="outline">Non-custodial</Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-vpay-ink">
            {isEmailUser
              ? "Liên kết lại ví Stellar vào tài khoản Email"
              : "Khôi phục cùng địa chỉ ví Stellar"}
          </h1>
          <p className="text-sm leading-relaxed text-vpay-muted">
            {isEmailUser
              ? "Nếu bạn vừa khôi phục ví trên thiết bị mới, hãy ký xác nhận lại để liên kết đúng địa chỉ ví vào tài khoản Email hiện tại."
              : "Toàn bộ giao dịch ký quỹ của bạn gắn với địa chỉ ví công khai. Chỉ cần khôi phục ví trong Varial và ký xác nhận lại để mở lại hồ sơ."}
          </p>
        </div>

        {isEmailUser && (
          <div className="space-y-1.5 rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/10 p-4 text-xs">
            <p className="font-semibold text-vpay-emerald-deep">
              Tài khoản đang đăng nhập: {user?.email}
            </p>
            {linkedWallets.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-vpay-muted">Ví hiện có:</span>
                {linkedWallets.map((addr) => (
                  <Badge key={addr} variant="outline" className="font-mono-tabular">
                    {truncateMiddle(addr, 6, 4)}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-vpay-muted">
                Chưa có ví Varial nào được liên kết với tài khoản này.
              </p>
            )}
          </div>
        )}

        <Alert variant="info">
          <KeyRound className="h-4 w-4" />
          <AlertTitle>Không bao giờ nhập cụm từ khôi phục lên website</AlertTitle>
          <AlertDescription className="text-xs leading-relaxed">
            Chỉ nhập cụm từ bí mật ngay trong ứng dụng hoặc tiện ích ví Varial (Freighter). VPay chỉ yêu cầu chữ ký xác nhận quyền sở hữu ví.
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
              desc: "Kiểm tra phần cài đặt mạng của ví Varial đang chọn mạng Testnet.",
            },
            {
              title: "3. Ký lại thông điệp xác thực",
              desc: "Bấm nút bên dưới để xác nhận quyền sở hữu ví mới. Phiên cũ vẫn được quản lý và thu hồi an toàn trong mục Bảo mật.",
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

        <TechDetails summary="Chi tiết kỹ thuật xác thực">
          Chuẩn ký: SEP-53 (Ed25519). Passphrase mạng:{" "}
          <code className="font-mono-tabular">{STELLAR_TESTNET_PASSPHRASE}</code>.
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

        <div className="space-y-3 pt-1">
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Button
              type="button"
              variant="accent"
              size="lg"
              className="flex-1"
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
                  {isEmailUser ? "Liên kết ví Varial ngay" : "Kết nối lại ví Varial ngay"}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
            {isEmailUser && (
              <Button variant="outline" size="lg" asChild>
                <Link href={nextPath}>Tiếp tục vào VPay</Link>
              </Button>
            )}
          </div>

          <div className="flex items-center justify-between text-xs text-vpay-muted">
            <Link
              href={isEmailUser ? VPAY_ROUTES.APP_SECURITY : VPAY_ROUTES.LOGIN}
              className="font-semibold text-vpay-ink hover:text-vpay-emerald hover:underline"
            >
              {isEmailUser ? "Mở cài đặt Bảo mật" : "Quay lại trang Đăng nhập"}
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
