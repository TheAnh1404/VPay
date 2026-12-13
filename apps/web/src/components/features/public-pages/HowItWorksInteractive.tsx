"use client";

import React, { useRef, useState } from "react";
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
  Truck,
  WalletCards,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { SharedTransactionTimeline } from "@/components/shared/SharedTransactionTimeline";
import { TechDetails } from "@/components/shared/TechDetails";
import { useLivePolicy } from "@/components/features/public-pages/policy-helper";
import { useSession } from "@/components/live/session";
import { formatDurationVi } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

interface HowItWorksStep {
  step: number;
  label: string;
  actor: string;
  title: string;
  summary: string;
  protectionHighlight: string;
  techSummary: string;
  icon: React.ComponentType<{ className?: string }>;
}

type RoleTab = "buyer" | "seller" | "dispute";

export function HowItWorksInteractive() {
  const { policy } = useLivePolicy();
  const { user } = useSession();
  const [activeStep, setActiveStep] = useState<number>(1);
  const [activeRole, setActiveRole] = useState<RoleTab>("buyer");
  const stepTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const assetCode = (policy.asset || "USDC").toUpperCase();
  const inspectionLabel = formatDurationVi(policy.inspection);

  const steps: HowItWorksStep[] = [
    {
      step: 1,
      label: "BƯỚC 01 • TẠO GIAO DỊCH",
      actor: "Người bán",
      title: "Thiết lập điều khoản & Tạo liên kết mời",
      summary: `Người bán khai báo thông tin sản phẩm, giá trị ${assetCode} (hoặc niêm yết VND quy đổi), cam kết tình trạng và điều kiện trả hàng để tạo liên kết mời bảo mật.`,
      protectionHighlight:
        "Mọi điều khoản được gắn phiên bản cố định — chống sửa đổi lén sau khi người mua đã xem.",
      techSummary: `Hợp đồng lưu bản chụp điều khoản (version + SHA-256 hash) qua API giao dịch.`,
      icon: FileCheck2,
    },
    {
      step: 2,
      label: "BƯỚC 02 • GIỮ CHỖ",
      actor: "Người mua",
      title: "Kiểm tra điều khoản & Giữ chỗ giao dịch",
      summary: `Người mua mở liên kết mời, đối chiếu thông số hàng hóa, thời hạn hậu kiểm và xác nhận giữ chỗ trong ${formatDurationVi(policy.reserve)}.`,
      protectionHighlight:
        "Khóa tạm thời quyền nhận giao dịch cho đúng một người mua để tránh xung đột thanh toán.",
      techSummary: "Chấp nhận lời mời tạo khóa giữ chỗ tạm thời cho địa chỉ ví người mua.",
      icon: WalletCards,
    },
    {
      step: 3,
      label: "BƯỚC 03 • KHÓA QUỸ",
      actor: "Người mua & Ví Varial",
      title: `Ký nạp ${assetCode} vào hợp đồng bảo chứng`,
      summary: `Người mua kiểm tra lại tổng giá trị (và tỷ giá VND nếu có), sau đó ký xác nhận bằng ví Varial để khóa ${assetCode} an toàn.`,
      protectionHighlight:
        "Tiền nằm trung lập trong hợp đồng thông minh — không bên nào có thể rút trái quy trình.",
      techSummary: `Giao dịch Soroban (hàm fund) trên mạng ${policy.network ?? "TESTNET"} với phí mạng ~0,1 XLM.`,
      icon: Lock,
    },
    {
      step: 4,
      label: "BƯỚC 04 • GIAO HÀNG & HẬU KIỂM",
      actor: "Người bán & Vận chuyển",
      title: `Gửi hàng trong ${formatDurationVi(policy.ship_window)} & Hậu kiểm ${inspectionLabel}`,
      summary:
        "Người bán khai báo mã vận đơn sau khi tiền đã khóa. Khi đơn hàng được xác nhận đã giao, đồng hồ hậu kiểm tự động kích hoạt.",
      protectionHighlight:
        "Thời điểm giao hàng và hạn chót hậu kiểm được ghi nhận minh bạch để bảo vệ cả hai bên.",
      techSummary: "Trạng thái chuyển đổi từ Shipped sang Inspecting kèm mốc deadline trên sổ cái.",
      icon: Truck,
    },
    {
      step: 5,
      label: "BƯỚC 05 • GIẢI NGÂN / PHÂN XỬ",
      actor: "Người mua / Trọng tài",
      title: "Giải ngân 100% hoặc Phân xử khiếu nại",
      summary:
        "Người mua hài lòng xác nhận giải ngân ngay. Nếu hàng lỗi hoặc sai mô tả, một bên mở khiếu nại trước hạn để đóng băng tiền và nộp bằng chứng.",
      protectionHighlight:
        "Hỗ trợ hoàn tiền 100%, giải ngân 100%, chia tiền theo tỷ lệ hoặc yêu cầu trả hàng có giám sát.",
      techSummary: "Thực thi lệnh release / dispute / decide on-chain và xuất biên nhận đối chiếu.",
      icon: Clock,
    },
  ];

  const rolePerspectives: Array<{
    id: RoleTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    headline: string;
    points: string[];
    ctaLabel: string;
    ctaHref: string;
    requiresAuth?: boolean;
  }> = [
    {
      id: "buyer",
      label: "Người mua",
      icon: ShoppingBag,
      headline: `Khóa ${assetCode} qua ví Varial, an tâm trọn thời gian hậu kiểm`,
      points: [
        "Xem trước toàn bộ điều khoản, cam kết và hạn trả hàng trước khi giữ chỗ.",
        `${assetCode} được giữ an toàn trong hợp đồng bảo chứng — người bán không thể tự ý rút trước khi giao.`,
        `Có đủ thời gian hậu kiểm (${inspectionLabel}) để xác nhận hài lòng hoặc mở khiếu nại.`,
        "Có thể yêu cầu hủy để hoàn tiền nếu người bán chưa bàn giao hàng cho đơn vị vận chuyển.",
      ],
      ctaLabel: "Tham gia qua mã mời",
      ctaHref: VPAY_ROUTES.JOIN_ROOT,
    },
    {
      id: "seller",
      label: "Người bán",
      icon: Store,
      headline: "Chỉ gửi hàng khi tiền đã khóa đủ, nhận giải ngân minh bạch",
      points: [
        `Tạo điều khoản chuẩn hóa theo ${assetCode} hoặc niêm yết VND quy đổi và gửi liên kết mời.`,
        "Chỉ đóng gói và khai báo vận đơn sau khi hệ thống xác nhận tiền đã được khóa 100%.",
        "Mọi mốc giao hàng và đếm ngược hậu kiểm được đồng bộ tự động.",
        "Hết hạn hậu kiểm không có khiếu nại, tiền ký quỹ đủ điều kiện giải ngân về ví bạn.",
      ],
      ctaLabel: user ? "Tạo giao dịch mới" : "Tạo giao dịch mới (cần đăng nhập)",
      ctaHref: VPAY_ROUTES.APP_TX_NEW,
      requiresAuth: !user,
    },
    {
      id: "dispute",
      label: "Phân xử tranh chấp",
      icon: Gavel,
      headline: "Hội đồng Cộng đồng & Trọng tài viên phân xử công bằng theo bằng chứng",
      points: [
        "Ảnh, video mở kiện hàng và tài liệu đối chất được gắn mã toàn vẹn SHA-256 chống chỉnh sửa.",
        "Hai bên có thể thương lượng trực tiếp bằng đề xuất chia tiền hoặc hoàn tiền ngay trên đơn.",
        "Hội đồng Cộng đồng (9 thành viên) rà soát và bỏ phiếu khách quan; Trọng tài viên thực thi phán quyết cuối cùng.",
        "Hỗ trợ hoàn tiền 100%, giải ngân 100%, chia tiền hoặc trả hàng hoàn tiền có giám sát.",
      ],
      ctaLabel: "Xem chính sách khiếu nại",
      ctaHref: VPAY_ROUTES.POLICIES,
    },
  ];

  const currentStepData =
    steps.find((s) => s.step === activeStep) ?? steps[0];
  const ActiveIcon = currentStepData.icon;
  const activeRoleData =
    rolePerspectives.find((r) => r.id === activeRole) ?? rolePerspectives[0];
  const ActiveRoleIcon = activeRoleData.icon;

  const handleStepKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      nextIdx = (idx + 1) % steps.length;
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      nextIdx = (idx - 1 + steps.length) % steps.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = steps.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setActiveStep(steps[nextIdx].step);
      stepTabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div className="space-y-14">
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald">
              Quy trình tương tác 5 giai đoạn
            </span>
            <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
              Dòng tiền &amp; trạng thái giao dịch qua từng bước
            </h2>
          </div>
          <p className="text-sm text-vpay-muted">
            Tài sản mặc định: <strong className="text-vpay-ink">{assetCode}</strong> • Phiên bản quy chế v{policy.version}
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          <div
            className="space-y-2.5 lg:col-span-5"
            role="tablist"
            aria-label="5 giai đoạn giao dịch ký quỹ"
          >
            {steps.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = item.step === activeStep;
              return (
                <button
                  key={item.step}
                  ref={(el) => {
                    stepTabRefs.current[idx] = el;
                  }}
                  id={`hiw-tab-${item.step}`}
                  type="button"
                  role="tab"
                  tabIndex={isSelected ? 0 : -1}
                  aria-selected={isSelected}
                  aria-controls="hiw-step-panel"
                  onClick={() => setActiveStep(item.step)}
                  onKeyDown={(e) => handleStepKeyDown(e, idx)}
                  className={cn(
                    "flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-all motion-reduce:transition-none",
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
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={cn(
                          "font-mono-tabular text-[11px] font-semibold uppercase tracking-wider",
                          isSelected ? "text-vpay-lime" : "text-vpay-emerald"
                        )}
                      >
                        {item.label}
                      </span>
                      <span
                        className={cn(
                          "text-xs",
                          isSelected ? "text-white/75" : "text-vpay-muted"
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

          <div
            id="hiw-step-panel"
            role="tabpanel"
            aria-labelledby={`hiw-tab-${currentStepData.step}`}
            className="lg:col-span-7"
          >
            <Card className="flex h-full flex-col justify-between rounded-xl border-border bg-surface-lowest p-6 shadow-elevated sm:p-8">
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-vpay-lime">
                      <ActiveIcon className="h-6 w-6" />
                    </div>
                    <div>
                      <Badge variant="emerald">{currentStepData.label}</Badge>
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

                <TechDetails summary="Chi tiết kỹ thuật bước này">
                  {currentStepData.techSummary}
                </TechDetails>
              </div>

              <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-9"
                    disabled={activeStep === 1}
                    onClick={() => setActiveStep((prev) => Math.max(1, prev - 1))}
                  >
                    Bước trước
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-9"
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
          txCode="VPAY-FLOW"
          compact
        />
      </section>

      <section className="border-y border-border bg-surface-low py-14">
        <div className="mx-auto max-w-7xl space-y-6 px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald">
                Quyền lợi từng vai trò
              </span>
              <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
                Cân bằng lợi ích giữa Người mua, Người bán &amp; Phân xử
              </h2>
            </div>

            <SegmentedTabs<RoleTab>
              ariaLabel="Chọn góc nhìn vai trò"
              value={activeRole}
              onValueChange={setActiveRole}
              items={rolePerspectives.map((r) => ({
                value: r.id,
                label: r.label,
              }))}
            />
          </div>

          <Card className="rounded-xl border-border bg-surface-lowest p-6 sm:p-8">
            <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
              <div className="space-y-4 lg:col-span-5">
                <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-surface-low text-vpay-ink">
                  <ActiveRoleIcon className="h-6 w-6 text-vpay-emerald" />
                </div>
                <h3 className="text-xl font-bold text-vpay-ink">
                  {activeRoleData.headline}
                </h3>
                <Button variant="accent" asChild>
                  <Link href={activeRoleData.ctaHref}>
                    {activeRoleData.ctaLabel}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:col-span-7">
                {activeRoleData.points.map((point) => (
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
        </div>
      </section>
    </div>
  );
}
