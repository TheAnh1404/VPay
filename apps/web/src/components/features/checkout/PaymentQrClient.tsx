"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, WalletCards } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { VPAY_ROUTES } from "@/lib/routes";

export function PaymentQrClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const txId = searchParams.get("tx")?.trim();

  useEffect(() => {
    if (txId) {
      router.replace(VPAY_ROUTES.CHECKOUT(txId));
    }
  }, [txId, router]);

  return (
    <div className="mx-auto max-w-xl px-4 py-12 sm:px-6">
      <Card className="rounded-2xl border-border bg-surface-lowest shadow-elevated">
        <CardContent className="space-y-4 p-6 text-center sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-vpay-emerald/10 text-vpay-emerald">
            <WalletCards className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-vpay-ink">
            Thanh toán ký quỹ XLM bằng ví Varial
          </h1>
          <p className="text-sm text-vpay-muted">
            VPay thực hiện ký nạp trực tiếp XLM Testnet vào hợp đồng thông minh
            Soroban thông qua ví Varial.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <Button variant="accent" asChild>
              <Link href={txId ? VPAY_ROUTES.CHECKOUT(txId) : VPAY_ROUTES.APP_TRANSACTIONS()}>
                {txId ? "Mở trang ký nạp XLM" : "Xem danh sách giao dịch"}
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
