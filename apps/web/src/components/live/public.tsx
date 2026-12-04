"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  LockKeyhole,
  PackageCheck,
  ScanLine,
  ShieldCheck,
  Ticket,
  WalletCards,
} from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { PublicFooter } from "@/components/layout/PublicFooter";
import { HeroEscrowPreview } from "@/components/features/public/HeroEscrowPreview";
import { FaqAccordion } from "@/components/features/public/FaqAccordion";
import { HelpCenterClient } from "@/components/features/public-pages/HelpCenterClient";
import { HowItWorksInteractive } from "@/components/features/public-pages/HowItWorksInteractive";
import { PoliciesClient } from "@/components/features/public-pages/PoliciesClient";
import { PricingCalculator } from "@/components/features/public-pages/PricingCalculator";
import { useLivePolicy } from "@/components/features/public-pages/policy-helper";
import { AuthSplitShell } from "@/components/features/auth/AuthSplitShell";
import { LoginClient } from "@/components/features/auth/LoginClient";
import { RecoveryClient } from "@/components/features/auth/RecoveryClient";
import { BuyerJoinClient } from "@/components/features/checkout/BuyerJoinClient";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SessionProvider, useSession } from "@/components/live/session";
import { duration, inviteToken, type Terms } from "./model";
import {
  formatAssetFromBaseUnits,
  formatDurationVi,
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

export function InviteEntry({
  title = "Bạn đã có mã mời hoặc liên kết giao dịch?",
  subtitle = "Dán mã 64 ký tự hoặc đường dẫn /join/... do người bán gửi để xem điều khoản và giữ chỗ.",
}: {
  title?: string;
  subtitle?: string;
}) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [err, setErr] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      const token = inviteToken(value);
      router.push(VPAY_ROUTES.JOIN_INVITE(token));
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Mã mời không hợp lệ");
    }
  };

  return (
    <Card className="rounded-2xl border-border bg-surface-lowest shadow-card">
      <CardContent className="p-5 sm:p-6">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-vpay-emerald/10 text-vpay-emerald">
              <Ticket className="h-5 w-5" />
            </div>
            <div>
              <label
                htmlFor="invite-code"
                className="block text-sm font-bold text-vpay-ink sm:text-base"
              >
                {title}
              </label>
              <p className="mt-0.5 text-xs text-vpay-muted">{subtitle}</p>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Input
              required
              id="invite-code"
              name="invite"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (err) setErr("");
              }}
              placeholder="Dán mã mời 64 hex hoặc URL /join/..."
              autoComplete="off"
              className="font-mono-tabular h-11 flex-1"
            />
            <Button type="submit" variant="accent" size="lg" className="h-11">
              Xem giao dịch
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>

          {err && (
            <Alert variant="destructive">
              <AlertDescription className="text-xs">{err}</AlertDescription>
            </Alert>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

const HOME_STEPS = [
  {
    Icon: LockKeyhole,
    step: "01",
    title: "Thống nhất điều khoản và ký quỹ",
    text: "Người bán gửi điều khoản qua link mời. Người mua xem, giữ chỗ và dùng ví Varial để ký quỹ trên Stellar Testnet.",
  },
  {
    Icon: PackageCheck,
    step: "02",
    title: "Giao hàng & Đồng hồ hậu kiểm",
    text: "Người bán khai vận đơn sau khi Funded. Khi trạng thái giao nhận đạt Delivered, cửa sổ hậu kiểm mặc định 72 giờ tự động bắt đầu.",
  },
  {
    Icon: ScanLine,
    step: "03",
    title: "Giải ngân hoặc Khiếu nại on-chain",
    text: "Người mua có thể xác nhận giải ngân sớm hoặc mở khiếu nại kèm chứng cứ trong thời hạn hậu kiểm.",
  },
];

export function Home() {
  const { policy, live } = useLivePolicy();

  return (
    <PublicFrame>
      <main>
        {/* Hero */}
        <section className="mx-auto max-w-7xl px-4 pb-12 pt-10 sm:px-6 sm:pt-14 lg:px-8 lg:pb-16">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-6">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="emerald">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Stellar Testnet × Soroban Smart Contract
                </Badge>
                <Badge variant="outline" className="font-mono-tabular">
                  {live ? `Policy v${policy.version}` : "Varial SEP-53"}
                </Badge>
              </div>

              <h1 className="text-3xl font-bold leading-tight tracking-tight text-vpay-ink sm:text-5xl">
                Ký quỹ cho giao dịch hàng hóa giữa hai bên.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-vpay-muted">
                Hai bên chốt điều khoản, khóa tài sản thử nghiệm trên hợp
                đồng Soroban trước khi gửi hàng và kiểm tra hàng đủ{" "}
                <strong className="text-vpay-ink">
                  {formatDurationVi(policy.inspection)}
                </strong>{" "}
                trước khi giải ngân — phí nền tảng{" "}
                <strong className="text-vpay-emerald">
                  {policy.fee ?? "0"}%
                </strong>
                .
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <Button variant="accent" size="lg" asChild>
                  <Link href={VPAY_ROUTES.APP_TX_NEW}>
                    Tạo giao dịch ký quỹ
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button variant="outline" size="lg" asChild>
                  <Link href="#loi-moi">
                    <Ticket className="h-4 w-4" />
                    Tham gia bằng mã mời
                  </Link>
                </Button>
              </div>

              <div className="grid grid-cols-3 gap-3 border-t border-border pt-5">
                <div>
                  <p className="font-mono-tabular text-lg font-bold text-vpay-ink sm:text-xl">
                    0%
                  </p>
                  <p className="text-xs text-vpay-muted">Phí nền tảng VPay</p>
                </div>
                <div>
                  <p className="font-mono-tabular text-lg font-bold text-vpay-ink sm:text-xl">
                    {formatDurationVi(policy.inspection)}
                  </p>
                  <p className="text-xs text-vpay-muted">Hậu kiểm mặc định</p>
                </div>
                <div>
                  <p className="font-mono-tabular text-lg font-bold text-vpay-emerald sm:text-xl">
                    SEP-53
                  </p>
                  <p className="text-xs text-vpay-muted">Xác thực ví Varial</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <HeroEscrowPreview inspectionSeconds={policy.inspection} />
            </div>
          </div>
        </section>

        {/* Invite Entry Strip */}
        <section id="loi-moi" className="mx-auto max-w-5xl px-4 pb-12 sm:px-6 lg:px-8">
          <InviteEntry />
        </section>

        {/* 3-step Flow */}
        <section className="border-y border-border bg-surface-low py-14">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald">
                  Cơ chế bảo vệ 2 chiều
                </span>
                <h2 className="mt-1 text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
                  Một giao dịch ký quỹ diễn ra thế nào?
                </h2>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link href={VPAY_ROUTES.HOW_IT_WORKS}>
                  Xem mô phỏng 5 bước
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              {HOME_STEPS.map(({ Icon, step, title, text }) => (
                <Card key={title} className="rounded-2xl border-border bg-surface-lowest">
                  <CardContent className="space-y-3 p-6">
                    <div className="flex items-center justify-between">
                      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-vpay-lime">
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="font-mono-tabular text-xs font-bold text-vpay-muted">
                        BƯỚC {step}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-vpay-ink">{title}</h3>
                    <p className="text-sm leading-relaxed text-vpay-muted">{text}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ & Bottom CTA */}
        <section className="mx-auto max-w-4xl space-y-8 px-4 py-14 sm:px-6 lg:px-8">
          <div className="text-center">
            <Badge variant="emerald">Giải đáp nhanh</Badge>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
              Câu hỏi thường gặp về VPay Stellar Escrow
            </h2>
          </div>

          <FaqAccordion />

          <div className="flex flex-col items-center justify-between gap-4 rounded-2xl bg-primary p-6 text-white sm:flex-row sm:p-8">
            <div className="space-y-1">
              <p className="text-lg font-bold">
                Sẵn sàng ký quỹ với ví Varial trên Stellar Testnet?
              </p>
              <p className="text-xs text-white/75">
                Không phí nền tảng • Xác thực SEP-53 • Theo dõi trực tiếp trên Soroban
              </p>
            </div>
            <Button variant="accent" size="lg" asChild>
              <Link href={VPAY_ROUTES.LOGIN}>
                <WalletCards className="h-4 w-4" />
                Đăng nhập VPay
              </Link>
            </Button>
          </div>
        </section>
      </main>
    </PublicFrame>
  );
}

export function Invitation({ token }: { token: string }) {
  return (
    <PublicFrame>
      <BuyerJoinClient token={token} />
    </PublicFrame>
  );
}

export function Login() {
  return (
    <AuthSplitShell>
      <LoginClient />
    </AuthSplitShell>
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
