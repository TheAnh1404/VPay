"use client";

import React from "react";
import Link from "next/link";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { PublicFooter } from "@/components/layout/PublicFooter";
import { InviteEntry } from "@/components/features/public/InviteEntry";
import { HelpCenterClient } from "@/components/features/public-pages/HelpCenterClient";
import { HowItWorksInteractive } from "@/components/features/public-pages/HowItWorksInteractive";
import { PoliciesClient } from "@/components/features/public-pages/PoliciesClient";
import { PricingCalculator } from "@/components/features/public-pages/PricingCalculator";
import { AuthSplitShell } from "@/components/features/auth/AuthSplitShell";
import { RecoveryClient } from "@/components/features/auth/RecoveryClient";
import { BuyerJoinClient } from "@/components/features/checkout/BuyerJoinClient";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SessionProvider, useSession } from "@/components/live/session";
import { duration, type Terms } from "./model";
import {
  formatAssetFromBaseUnits,
  formatVndInteger,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";

export function TermsDetails({ t }: { t: Terms }) {
  const asset = (t.escrowAsset || t.asset || "XLM").toUpperCase();
  const valueDisplay =
    t.pricingMode === "VND_QUOTED" && t.amountVnd
      ? `${formatVndInteger(t.amountVnd)} (${asset})`
      : formatAssetFromBaseUnits(t.amount, asset, { showUnit: true });
  const facts = [
    ["Hàng hóa", t.title],
    ["Số lượng", String(t.quantity)],
    ["Tổng giá trị", valueDisplay],
    ["Phí nền tảng", `0 ${asset}`],
    ["Hậu kiểm", duration(t.inspection)],
    ["Hạn gửi hàng", duration(t.ship_window)],
    ["Hạn hoàn hàng", duration(t.return_window)],
  ];
  const prose = [
    ["Mô tả", t.description],
    ["Tình trạng", t.condition],
    ["Cam kết", t.commitments],
    ["Điều kiện trả hàng", t.returnTerms],
  ].filter(([, v]) => Boolean(v));

  return (
    <div className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {facts.map(([k, v]) => (
          <div
            key={k}
            className="rounded-xl border border-border bg-surface-low p-3"
          >
            <dt className="text-[11px] font-medium text-vpay-muted">{k}</dt>
            <dd className="mt-1 font-mono-tabular text-sm font-semibold text-vpay-ink">
              {v}
            </dd>
          </div>
        ))}
      </dl>
      {prose.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {prose.map(([k, v]) => (
            <div
              key={k}
              className="rounded-xl border border-border bg-surface p-3.5 text-sm"
            >
              <strong className="block text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                {k}
              </strong>
              <p className="mt-1 whitespace-pre-wrap text-vpay-ink">{v}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PublicFrame({ children }: { children: React.ReactNode }) {
  const session = useSession();
  return (
    <SessionProvider value={session}>
      <div className="flex min-h-screen flex-col bg-surface text-vpay-ink">
        <PublicHeader />
        <div className="flex-1">{children}</div>
        <PublicFooter />
      </div>
    </SessionProvider>
  );
}

export function Invitation({ token }: { token: string }) {
  return (
    <PublicFrame>
      <BuyerJoinClient token={token} />
    </PublicFrame>
  );
}

export function Info({
  page,
}: {
  page: "help" | "policies" | "pricing" | "how-it-works" | "recovery";
}) {
  if (page === "recovery") {
    return (
      <AuthSplitShell
        badgeText="Khôi phục ví Stellar • Non-custodial"
        asideTitle="Khôi phục truy cập chỉ bằng đúng địa chỉ ví của bạn."
        asideDescription="Khôi phục ví trong Varial và ký lại SEP-53 để mở lại các đơn ký quỹ gắn với ví đó."
      >
        <RecoveryClient />
      </AuthSplitShell>
    );
  }

  return (
    <PublicFrame>
      <main className="mx-auto max-w-7xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
        {page === "how-it-works" && (
          <>
            <div className="space-y-2 border-b border-border pb-6">
              <Badge variant="emerald">Stellar Testnet × Soroban</Badge>
              <h1 className="text-3xl font-bold tracking-tight text-vpay-ink">
                Cơ chế hoạt động ký quỹ
              </h1>
              <p className="max-w-2xl text-sm text-vpay-muted">
                Tìm hiểu toàn bộ vòng đời giao dịch từ lúc người bán tạo thỏa
                thuận, người mua ký quỹ bằng Varial đến hậu kiểm và trọng tài.
              </p>
            </div>
            <HowItWorksInteractive />
          </>
        )}

        {page === "pricing" && (
          <>
            <div className="space-y-2 border-b border-border pb-6">
              <Badge variant="emerald">Biểu phí minh bạch</Badge>
              <h1 className="text-3xl font-bold tracking-tight text-vpay-ink">
                Tài sản ký quỹ và phí trên Testnet
              </h1>
              <p className="max-w-2xl text-sm text-vpay-muted">
                VPay không thu phí phần trăm giao dịch. Người ký chỉ trả phí
                mạng Stellar Testnet trả bằng XLM và hiển thị trong ví Varial.
                Khi USDC được bật, người bán có thể niêm yết VND và người mua
                xem số USDC, tỷ giá và hạn báo giá trước khi ký.
              </p>
            </div>
            <PricingCalculator />
          </>
        )}

        {page === "help" && (
          <>
            <div className="space-y-2 border-b border-border pb-6">
              <Badge variant="emerald">Trung tâm hỗ trợ</Badge>
              <h1 className="text-3xl font-bold tracking-tight text-vpay-ink">
                Trợ giúp giao dịch &amp; Vận hành ví Varial
              </h1>
              <p className="max-w-2xl text-sm text-vpay-muted">
                Tra cứu hướng dẫn kết nối Varial SEP-53, tham gia lời mời, ký
                quỹ, hậu kiểm và đối soát Stellar.
              </p>
            </div>
            <InviteEntry />
            <>
              <HelpCenterClient />
              <Button asChild variant="outline">
                <Link href={VPAY_ROUTES.APP_SUPPORT}>Gửi yêu cầu hỗ trợ</Link>
              </Button>
            </>
          </>
        )}

        {page === "policies" && (
          <>
            <div className="space-y-2 border-b border-border pb-6">
              <Badge variant="emerald">Chính sách giao thức</Badge>
              <h1 className="text-3xl font-bold tracking-tight text-vpay-ink">
                Chính sách Ký quỹ, Hậu kiểm &amp; Trọng tài
              </h1>
              <p className="max-w-2xl text-sm text-vpay-muted">
                Tham số chính sách được đồng bộ trực tiếp từ API máy chủ VPay và
                gắn phiên bản vào từng hợp đồng giao dịch.
              </p>
            </div>
            <PoliciesClient />
          </>
        )}
      </main>
    </PublicFrame>
  );
}
