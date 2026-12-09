"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FileCheck2,
  Gavel,
  Lock,
  ShieldCheck,
  ShoppingBag,
  Store,
  Terminal,
  Truck,
  WalletCards,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SharedTransactionTimeline } from "@/components/shared/SharedTransactionTimeline";
import { useLivePolicy } from "@/components/features/public-pages/policy-helper";
import { formatDurationVi } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

interface HowItWorksStep {
  step: number;
  code: string;
  actor: string;
  title: string;
  summary: string;
  protectionHighlight: string;
  stellarAction: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ROLE_PERSPECTIVES = [
  {
    id: "buyer",
    label: "Góc nhìn Người mua",
    icon: ShoppingBag,
    headline: "Ký nạp USDC / XLM bằng Varial, bảo vệ trọn cửa sổ hậu kiểm",
    points: [
      "Xem trước toàn bộ điều khoản, cam kết và hạn trả hàng trước khi giữ chỗ.",
      "Circle USDC / XLM khóa trong Soroban Smart Contract — người bán không thể tự ý rút trước khi giao.",
      "Có đủ thời gian hậu kiểm thực tế để xác nhận hài lòng hoặc mở khiếu nại on-chain.",
      "Có thể yêu cầu hủy (request_cancel) nếu người bán chưa bàn giao hàng cho vận chuyển.",
    ],
    ctaLabel: "Tham gia qua mã mời",
    ctaHref: VPAY_ROUTES.JOIN_ROOT,
  },
  {
    id: "seller",
    label: "Góc nhìn Người bán",
    icon: Store,
    headline: "Chỉ gửi hàng khi tiền đã khóa on-chain, quyết toán minh bạch",
    points: [
      "Tạo điều khoản chuẩn hóa theo Circle USDC hoặc VND quy đổi USDC và phát hành liên kết mời.",
      "Chỉ khai báo vận đơn gửi hàng sau khi contract xác nhận trạng thái Funded.",
      "Mọi mốc giao hàng và đếm ngược hậu kiểm được đồng bộ tự động qua worker.",
      "Nếu hết hạn hậu kiểm không có khiếu nại, tiền ký quỹ được giải ngân tự động.",
    ],
    ctaLabel: "Tạo giao dịch Người bán",
    ctaHref: VPAY_ROUTES.APP_TX_NEW,
  },
  {
    id: "arbitration",
    label: "Cơ chế Trọng tài",
    icon: Gavel,
    headline: "Phân xử độc lập bằng chứng cứ SHA-256 & lệnh decide on-chain",
    points: [
      "Bằng chứng ảnh/video/PDF được băm SHA-256 toàn vẹn và lưu kèm lịch sử deal.",
      "Người mua và người bán có thể gửi phản hồi (Response) trong luồng tranh chấp.",
      "Trọng tài được phân công có thể yêu cầu trả hàng (ReturnRequired) hoặc chia tỷ lệ.",
      "Mọi phán quyết đều thực thi trực tiếp trên hợp đồng Soroban và có Tx Hash đối chiếu.",
    ],
    ctaLabel: "Mở cổng Trọng tài",
    ctaHref: VPAY_ROUTES.ARBITRATION_CASES,
  },
];

export function HowItWorksInteractive() {
  const { policy } = useLivePolicy();
  const [activeStep, setActiveStep] = useState<number>(1);

  const steps: HowItWorksStep[] = [
    {
      step: 1,
      code: "BƯỚC 01 • AWAITING_BUYER",
      actor: "Người bán",
      title: "Thiết lập điều khoản & Tạo liên kết mời",
      summary:
        "Người bán khai báo sản phẩm, giá trị Circle USDC hoặc VND quy đổi USDC, cam kết tình trạng và chính sách trả hàng để nhận mã mời bảo mật.",
      protectionHighlight:
        "Mọi điều khoản được băm SHA-256 gắn với phiên bản v1 — chống sửa đổi lén sau khi người mua xem.",
      stellarAction: "POST /api/v1/transactions (version + terms hash)",
      icon: FileCheck2,
    },
    {
      step: 2,
      code: "BƯỚC 02 • RESERVED",
      actor: "Người mua",
      title: "Kiểm tra thỏa thuận & Giữ chỗ giao dịch",
      summary: `Người mua mở /join/[token], kết nối ví Varial, đối chiếu phiên bản điều khoản và xác nhận giữ chỗ trong ${formatDurationVi(policy.reserve)}.`,
      protectionHighlight:
        "Khóa tạm thời quyền nhận giao dịch cho đúng một người mua để tránh xung đột nạp tiền.",
      stellarAction: "POST /api/v1/invites/:token/accept",
      icon: WalletCards,
    },
    {
      step: 3,
      code: "BƯỚC 03 • FUNDED",
      actor: "Người mua & Varial",
      title: "Ký lệnh fund khóa tài sản trên hợp đồng Soroban",
      summary:
        "Backend chuẩn bị giao dịch Soroban có chữ ký điều phối viên; người mua ký xác nhận bằng ví Varial trên Stellar Testnet để khóa USDC / XLM vào contract.",
      protectionHighlight:
        "Tài sản ký quỹ nằm tại địa chỉ hợp đồng thông minh Soroban — không bên nào có thể rút trái quy trình.",
      stellarAction: "Soroban fund() + Coordinator Auth",
      icon: Lock,
    },
    {
      step: 4,
      code: "BƯỚC 04 • SHIPPED -> INSPECTING",
      actor: "Người bán & Vận chuyển",
      title: `Khai vận đơn trong ${formatDurationVi(policy.ship_window)} & Hậu kiểm ${formatDurationVi(policy.inspection)}`,
      summary:
        "Người bán khai báo mã vận đơn outbound. Khi trạng thái giao nhận đạt Delivered, đồng hồ đếm ngược hậu kiểm tự động kích hoạt.",
      protectionHighlight:
        "Thời điểm giao hàng và hạn chót hậu kiểm được đồng bộ lên sổ cái để tính quyền khiếu nại chính xác.",
      stellarAction: "shipped() -> delivered() on Soroban",
      icon: Truck,
    },
    {
      step: 5,
      code: "BƯỚC 05 • RELEASED / DISPUTED",
      actor: "Người mua / Trọng tài",
      title: "Giải ngân 100% hoặc Phân xử tranh chấp",
      summary:
        "Người mua hài lòng ký lệnh release để giải ngân ngay. Nếu hàng lỗi/sai cam kết, một bên ký dispute trước deadline để đóng băng và nộp chứng cứ SHA-256.",
      protectionHighlight:
        "Hỗ trợ hoàn 100%, giải ngân 100%, chia tỷ lệ hoặc luồng trả hàng ReturnRequired có giám sát.",
      stellarAction: "release() / dispute() / decide()",
      icon: Clock,
    },
  ];

  const currentStepData =
    steps.find((s) => s.step === activeStep) ?? steps[0];
  const ActiveIcon = currentStepData.icon;

  return (
    <div className="space-y-16">
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald">
              Quy trình tương tác 5 bước
            </span>
            <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
              Dòng tiền &amp; trạng thái hợp đồng Soroban qua từng giai đoạn
            </h2>
          </div>
          <p className="text-sm text-vpay-muted">
            Tham số trực tiếp theo Policy v{policy.version} ({policy.network ?? "TESTNET"}).
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-2.5 lg:col-span-5">
            {steps.map((item) => {
              const Icon = item.icon;
              const isSelected = item.step === activeStep;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => setActiveStep(item.step)}
                  className={cn(
                    "flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-all",
                    isSelected
                      ? "border-primary bg-primary text-white shadow-elevated"
                      : "border-border bg-surface-lowest text-vpay-ink hover:border-vpay-outline hover:bg-surface-low/60"
                  )}
                >
                  <div
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
                      isSelected
                        ? "bg-vpay-lime text-vpay-lime-ink"
                        : "bg-surface-low text-vpay-ink"
                    )}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          "font-mono-tabular text-[11px] font-semibold uppercase tracking-wider",
                          isSelected ? "text-vpay-lime" : "text-vpay-emerald"
                        )}
                      >
                        {item.code}
                      </span>
                      <span
                        className={cn(
                          "text-[11px]",
                          isSelected ? "text-white/70" : "text-vpay-muted"
                        )}
                      >
                        {item.actor}
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm font-semibold">{item.title}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-7">
            <Card className="flex h-full flex-col justify-between rounded-2xl border-border bg-surface-lowest p-6 shadow-elevated sm:p-8">
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-vpay-lime">
                      <ActiveIcon className="h-6 w-6" />
                    </div>
                    <div>
                      <Badge variant="emerald">{currentStepData.code}</Badge>
                      <h3 className="mt-1 text-xl font-bold text-vpay-ink">
                        {currentStepData.title}
                      </h3>
                    </div>
                  </div>
                  <Badge variant="secondary">
                    Bên thực hiện: {currentStepData.actor}
                  </Badge>
                </div>

                <p className="text-sm leading-relaxed text-vpay-muted sm:text-base">
                  {currentStepData.summary}
                </p>

                <div className="rounded-xl border border-vpay-emerald/25 bg-vpay-emerald/10 p-4">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-vpay-emerald" />
                    <div>
                      <span className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald-deep">
                        Điểm bảo vệ cốt lõi
                      </span>
                      <p className="mt-1 text-sm font-medium text-vpay-ink">
                        {currentStepData.protectionHighlight}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-surface-low p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-vpay-ink">
                      <Terminal className="h-4 w-4 text-vpay-emerald" />
                      <span>Hành động API / Soroban</span>
                    </div>
                    <code className="font-mono-tabular rounded-md bg-surface-lowest px-2.5 py-1 text-xs font-semibold text-vpay-emerald-deep ring-1 ring-border">
                      {currentStepData.stellarAction}
                    </code>
                  </div>
                  <p className="mt-2 text-xs text-vpay-muted">
                    Tất cả giao dịch sử dụng Circle USDC / XLM trên Stellar Testnet và chữ ký
                    Varial SEP-53, giúp kiểm chứng độc lập trên Stellar Explorer.
                  </p>
                </div>
              </div>

              <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={activeStep === 1}
                    onClick={() => setActiveStep((prev) => Math.max(1, prev - 1))}
                  >
                    Bước trước
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={activeStep === steps.length}
                    onClick={() =>
                      setActiveStep((prev) => Math.min(steps.length, prev + 1))
                    }
                  >
                    Bước tiếp theo
                  </Button>
                </div>
                <span className="font-mono-tabular text-xs font-medium text-vpay-muted">
                  Bước {currentStepData.step} / {steps.length}
                </span>
              </div>
            </Card>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SharedTransactionTimeline
          currentStatus="Inspecting"
          txCode="SOROBAN-FLOW"
          compact
        />
      </section>

      <section className="border-y border-border bg-surface-low py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 max-w-2xl">
            <span className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald">
              Quyền lợi từng vai trò
            </span>
            <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
              Cân bằng lợi ích giữa Người mua, Người bán &amp; Trọng tài
            </h2>
          </div>

          <Tabs defaultValue="buyer" className="w-full">
            <TabsList className="grid h-auto w-full grid-cols-1 gap-1 sm:inline-grid sm:w-auto sm:grid-cols-3">
              {ROLE_PERSPECTIVES.map((role) => {
                const Icon = role.icon;
                return (
                  <TabsTrigger
                    key={role.id}
                    value={role.id}
                    className="gap-2 py-2.5"
                  >
                    <Icon className="h-4 w-4" />
                    {role.label}
                  </TabsTrigger>
                );
              })}
            </TabsList>

            {ROLE_PERSPECTIVES.map((role) => {
              const Icon = role.icon;
              return (
                <TabsContent key={role.id} value={role.id} className="mt-6">
                  <Card className="rounded-2xl p-6 sm:p-8">
                    <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
                      <div className="space-y-4 lg:col-span-5">
                        <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-surface-low text-vpay-ink">
                          <Icon className="h-6 w-6" />
                        </div>
                        <h3 className="text-xl font-bold text-vpay-ink">
                          {role.headline}
                        </h3>
                        <Button variant="accent" asChild>
                          <Link href={role.ctaHref}>
                            {role.ctaLabel}
                            <ArrowRight className="h-4 w-4" />
                          </Link>
                        </Button>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2 lg:col-span-7">
                        {role.points.map((point) => (
                          <div
                            key={point}
                            className="flex items-start gap-2.5 rounded-xl border border-border bg-surface p-4"
                          >
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
                            <p className="text-sm leading-relaxed text-vpay-ink">
                              {point}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </Card>
                </TabsContent>
              );
            })}
          </Tabs>
        </div>
      </section>
    </div>
  );
}
