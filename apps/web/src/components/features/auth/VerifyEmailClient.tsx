"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { usePublicIdentity } from "@/components/live/session";
import { VPAY_ROUTES } from "@/lib/routes";

export function VerifyEmailClient() {
  const router = useRouter();
  const { user } = usePublicIdentity();

  useEffect(() => {
    if (user) router.replace(VPAY_ROUTES.APP_DASHBOARD);
  }, [user, router]);

  return (
    <Card className="rounded-2xl border-border bg-surface-lowest shadow-elevated">
      <CardContent className="space-y-5 p-6 sm:p-8">
        <div className="space-y-2">
          <Badge variant="emerald">
            <ShieldCheck className="h-3.5 w-3.5" />
            Xác thực SEP-53
          </Badge>
          <h2 className="text-2xl font-bold tracking-tight text-vpay-ink">
            Xác thực bằng chữ ký ví Stellar
          </h2>
          <p className="text-sm leading-relaxed text-vpay-muted">
            VPay không sử dụng mã OTP qua email. Mọi phiên đăng nhập được xác
            minh bằng chữ ký mật mã SEP-53 từ ví Varial của bạn.
          </p>
        </div>

        <Button variant="accent" size="lg" className="w-full" asChild>
          <Link href={VPAY_ROUTES.LOGIN}>
            Đi tới Đăng nhập Varial
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
