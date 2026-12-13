"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  FileCheck2,
  Gavel,
  Lock,
  Package,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Cuboid3D } from "@/components/features/landing/Cuboid3D";
import { useLivePolicy } from "@/components/features/public-pages/policy-helper";
import { formatDurationVi } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

interface FlowStep {
  id: string;
  stepNum: string;
  title: string;
  subtitle: string;
  description: string;
  vaultState: string;
  parcelState: string;
  parcelX: number;
  vaultLiftY: number;
  lidLiftY: number;
  badge: string;
  Icon: React.ComponentType<{ className?: string }>;
}

type CameraAngle = "iso" | "front" | "top";

const CAMERA_ANGLES: Record<CameraAngle, { rx: number; ry: number; label: string }> = {
  iso: { rx: -20, ry: -28, label: "Góc 3D" },
  front: { rx: -8, ry: 0, label: "Chính diện" },
  top: { rx: -42, ry: -12, label: "Từ trên" },
};

export function EscrowFlowShowcase() {
  const { policy } = useLivePolicy();
  const inspectionLabel = formatDurationVi(policy.inspection);
  const [activeIndex, setActiveIndex] = useState(0);
  const [camera, setCamera] = useState<CameraAngle>("iso");
  const [pointerOffset, setPointerOffset] = useState({ rx: 0, ry: 0 });
  const [reducedMotion, setReducedMotion] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const steps: FlowStep[] = [
    {
      id: "step-terms",
      stepNum: "01",
      title: "Chốt điều khoản & Tạo liên kết mời",
      subtitle: "Hai bên thống nhất cam kết trước khi bắt đầu",
      description:
        "Người bán khai báo mô tả sản phẩm, điều kiện giao nhận và thời hạn hậu kiểm. VPay khóa phiên bản điều khoản và sinh liên kết mời độc nhất để người mua kiểm tra kỹ trước khi xác nhận.",
      vaultState: "Chờ người mua xác nhận điều khoản",
      parcelState: "Kiện hàng đang ở phía Người bán",
      parcelX: -110,
      vaultLiftY: 16,
      lidLiftY: -40,
      badge: "Bước 1 • Thống nhất điều khoản",
      Icon: FileCheck2,
    },
    {
      id: "step-fund",
      stepNum: "02",
      title: "Khóa két bảo chứng hai chiều",
      subtitle: "Két trung lập niêm phong an toàn trước khi giao",
      description:
        "Người mua ký xác nhận tham gia và kích hoạt két bảo chứng trung lập. Người bán thấy rõ giao dịch đã được bảo chứng 100% nên hoàn toàn yên tâm đóng gói gửi hàng.",
      vaultState: "Két bảo chứng đã đóng nắp niêm phong",
      parcelState: "Sẵn sàng rời bến Người bán",
      parcelX: -54,
      vaultLiftY: 0,
      lidLiftY: -46,
      badge: "Bước 2 • Niêm phong bảo chứng",
      Icon: Lock,
    },
    {
      id: "step-inspect",
      stepNum: "03",
      title: `Giao hàng & ${inspectionLabel}`,
      subtitle: "Kiểm tra hàng thực tế tại nhà trước khi mở khóa",
      description: `Người bán bàn giao vận đơn. Khi đơn hàng giao tới nơi, đồng hồ ${inspectionLabel.toLowerCase()} kích hoạt để người mua kiểm tra thực tế sản phẩm thay vì phải kiểm vội ngoài cửa.`,
      vaultState: "Tiếp tục giữ nguyên trạng thái khóa",
      parcelState: "Kiện hàng đã tới tay Người mua",
      parcelX: 110,
      vaultLiftY: 0,
      lidLiftY: -46,
      badge: `Bước 3 • ${inspectionLabel}`,
      Icon: Truck,
    },
    {
      id: "step-settle",
      stepNum: "04",
      title: "Mở khóa hoàn tất hoặc Phân xử",
      subtitle: "Quyền lợi trao đúng bên theo điều khoản",
      description:
        "Khi người mua xác nhận hài lòng (hoặc hết hạn hậu kiểm không có khiếu nại), két bảo chứng tự động mở khóa cho người bán. Nếu có khiếu nại, Hội đồng Cộng đồng & Trọng tài viên phân xử dựa trên bằng chứng.",
      vaultState: "Nắp két mở khóa hoàn tất giao dịch",
      parcelState: "Giao nhận thành công / Xử lý theo phán quyết",
      parcelX: 110,
      vaultLiftY: -6,
      lidLiftY: -78,
      badge: "Bước 4 • Hoàn tất minh bạch",
      Icon: CheckCircle2,
    },
  ];

  const current = steps[activeIndex] ?? steps[0];
  const ActiveIcon = current.Icon;

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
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
      setActiveIndex(nextIdx);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion || e.pointerType === "touch") return;
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setPointerOffset({
      rx: -ny * 10,
      ry: nx * 16,
    });
  };

  const cam = CAMERA_ANGLES[camera];
  const worldRx = cam.rx + pointerOffset.rx;
  const worldRy = cam.ry + pointerOffset.ry;

  return (
    <div className="grid gap-6 lg:grid-cols-12 lg:items-stretch">
      {/* Left: 4 keyboard-accessible 3D step tabs */}
      <div className="space-y-3 lg:col-span-5" role="tablist" aria-label="4 bước ký quỹ VPay">
        {steps.map((step, idx) => {
          const Icon = step.Icon;
          const isActive = idx === activeIndex;
          return (
            <button
              key={step.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={`flow-tab-${step.id}`}
              type="button"
              role="tab"
              tabIndex={isActive ? 0 : -1}
              aria-selected={isActive}
              aria-controls="escrow-flow-stage"
              onClick={() => setActiveIndex(idx)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={cn(
                "flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-all motion-reduce:transition-none",
                isActive
                  ? "border-primary bg-primary text-white shadow-elevated"
                  : "border-border bg-surface-lowest text-vpay-ink hover:border-vpay-outline hover:bg-surface-low/60"
              )}
            >
              <div
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg font-mono-tabular text-sm font-bold",
                  isActive
                    ? "bg-vpay-lime text-vpay-lime-ink"
                    : "bg-surface-low text-vpay-ink"
                )}
              >
                {step.stepNum}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold">{step.title}</p>
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      isActive ? "text-vpay-lime" : "text-vpay-emerald"
                    )}
                  />
                </div>
                <p
                  className={cn(
                    "mt-0.5 text-xs",
                    isActive ? "text-white/75" : "text-vpay-muted"
                  )}
                >
                  {step.subtitle}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Right: Interactive 3D Diorama Stage */}
      <div
        id="escrow-flow-stage"
        role="tabpanel"
        aria-labelledby={`flow-tab-${current.id}`}
        className="lg:col-span-7"
      >
        <Card className="flex h-full flex-col justify-between rounded-xl border-border bg-surface-lowest shadow-elevated">
          <CardContent className="flex flex-1 flex-col justify-between space-y-5 p-5 sm:p-7">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Badge variant="emerald">{current.badge}</Badge>
                <div className="flex items-center gap-1.5" role="group" aria-label="Góc nhìn 3D">
                  <Compass className="hidden h-3.5 w-3.5 text-vpay-muted sm:inline" />
                  {(Object.keys(CAMERA_ANGLES) as CameraAngle[]).map((angleKey) => (
                    <button
                      key={angleKey}
                      type="button"
                      aria-pressed={camera === angleKey}
                      onClick={() => {
                        setCamera(angleKey);
                        setPointerOffset({ rx: 0, ry: 0 });
                      }}
                      className={cn(
                        "min-h-9 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                        camera === angleKey
                          ? "border-primary bg-primary text-vpay-lime"
                          : "border-border bg-surface-low text-vpay-ink hover:bg-surface-container"
                      )}
                    >
                      {CAMERA_ANGLES[angleKey].label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3D Diorama Canvas: Seller Dock <-> Central Escrow Vault <-> Buyer Dock */}
              <div
                ref={stageRef}
                onPointerMove={handleStagePointerMove}
                onPointerLeave={() => setPointerOffset({ rx: 0, ry: 0 })}
                className="relative h-56 w-full overflow-hidden rounded-xl border border-border bg-surface-low sm:h-64"
                style={{ perspective: "1050px" }}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 top-1/2 h-44 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-vpay-lime/25 blur-3xl"
                />

                {/* 3D World Container (scaled cleanly on 360px–390px mobile) */}
                <div className="pointer-events-none absolute inset-0 scale-[0.78] sm:scale-100">
                  <div
                    className="pointer-events-none absolute left-1/2 top-[58%] h-0 w-0 transition-transform duration-300 ease-out motion-reduce:transition-none"
                    style={{
                      transformStyle: "preserve-3d",
                      transform: `rotateX(${worldRx}deg) rotateY(${worldRy}deg)`,
                    }}
                  >
                  {/* Main Platform */}
                  <Cuboid3D
                    width={310}
                    height={14}
                    depth={136}
                    style={{ transform: "translateY(42px)" }}
                    faceClassName="bg-primary border-white/15"
                    topClassName="bg-surface-container-high border-border"
                    sideClassName="bg-vpay-charcoal border-white/10"
                  />

                  {/* Delivery Rail Highlight */}
                  <Cuboid3D
                    width={250}
                    height={4}
                    depth={20}
                    style={{ transform: "translateY(33px) translateZ(26px)" }}
                    faceClassName="bg-vpay-emerald/30 border-vpay-emerald/40"
                    topClassName="bg-vpay-emerald/25 border-vpay-emerald/40"
                  />

                  {/* Seller Dock (Left) */}
                  <Cuboid3D
                    width={64}
                    height={10}
                    depth={76}
                    style={{ transform: "translateX(-110px) translateY(30px)" }}
                    faceClassName="bg-primary border-white/20"
                    topClassName="bg-vpay-charcoal border-vpay-lime/40"
                  />

                  {/* Buyer Dock (Right) */}
                  <Cuboid3D
                    width={64}
                    height={10}
                    depth={76}
                    style={{ transform: "translateX(110px) translateY(30px)" }}
                    faceClassName="bg-vpay-emerald border-white/25"
                    topClassName="bg-vpay-emerald border-vpay-lime/50"
                  />

                  {/* Central Glass Protection Vault */}
                  <Cuboid3D
                    width={84}
                    height={74}
                    depth={84}
                    style={{
                      transform: `translateY(${current.vaultLiftY}px) translateZ(-12px)`,
                      transition: reducedMotion ? "none" : "transform 450ms ease",
                    }}
                    faceClassName={cn(
                      "backdrop-blur-[2px] transition-colors duration-300",
                      activeIndex === 0
                        ? "bg-surface-lowest/40 border-border"
                        : activeIndex === 3
                          ? "bg-vpay-emerald-soft/30 border-vpay-emerald/60"
                          : "bg-vpay-lime/20 border-vpay-emerald/60"
                    )}
                    topClassName="bg-transparent border-transparent"
                  />

                  {/* Vault Lock Core inside Glass Vault */}
                  <Cuboid3D
                    width={38}
                    height={38}
                    depth={38}
                    style={{
                      transform: `translateY(${current.vaultLiftY + 12}px) translateZ(-12px)`,
                      transition: reducedMotion ? "none" : "transform 450ms ease",
                    }}
                    faceClassName={cn(
                      "flex items-center justify-center border-white/30",
                      activeIndex === 0
                        ? "bg-surface-container-high text-vpay-muted"
                        : activeIndex === 3
                          ? "bg-vpay-emerald text-white"
                          : "bg-primary text-vpay-lime"
                    )}
                    topClassName="bg-vpay-charcoal border-white/20"
                  >
                    <Lock className="h-4 w-4" />
                  </Cuboid3D>

                  {/* Vault Lid */}
                  <Cuboid3D
                    width={90}
                    height={8}
                    depth={90}
                    style={{
                      transform: `translateY(${current.lidLiftY}px) translateZ(-12px)`,
                      transition: reducedMotion ? "none" : "transform 450ms ease",
                    }}
                    faceClassName={
                      activeIndex === 3 ? "bg-vpay-emerald border-white/30" : "bg-primary border-white/20"
                    }
                    topClassName={
                      activeIndex === 3 ? "bg-vpay-lime border-vpay-lime-ink/20" : "bg-vpay-charcoal border-white/20"
                    }
                  />

                  {/* Traveling 3D Parcel Box along front track */}
                    <Cuboid3D
                      width={42}
                      height={34}
                      depth={42}
                      style={{
                        transform: `translateX(${current.parcelX}px) translateY(12px) translateZ(26px)`,
                        transition: reducedMotion ? "none" : "transform 500ms cubic-bezier(0.22, 1, 0.36, 1)",
                      }}
                      faceClassName="flex items-center justify-center bg-vpay-lime text-vpay-lime-ink border-vpay-lime-ink/25"
                      topClassName="bg-vpay-lime-container border-vpay-lime-ink/25"
                      sideClassName="bg-vpay-lime border-vpay-lime-ink/20"
                    >
                      <Package className="h-4 w-4" />
                    </Cuboid3D>
                  </div>
                </div>

                {/* Legend pills on stage */}
                <div className="pointer-events-none absolute inset-x-3 bottom-2.5 z-20 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-lowest/90 px-2.5 py-1 font-semibold text-vpay-ink backdrop-blur-sm">
                      <span className="h-2.5 w-2.5 rounded-sm bg-vpay-lime border border-vpay-lime-ink/30" />
                      Kiện hàng: {current.parcelState}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-lowest/90 px-2.5 py-1 font-semibold text-vpay-emerald-deep backdrop-blur-sm">
                      <span className="h-2.5 w-2.5 rounded-sm bg-vpay-emerald" />
                      {current.vaultState}
                    </span>
                  </div>
                </div>
              </div>

              {/* Active Step Details */}
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-vpay-lime">
                  <ActiveIcon className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold tracking-tight text-vpay-ink">
                    {current.title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-vpay-muted">
                    {current.description}
                  </p>
                </div>
              </div>

              {/* Dual-Key Status Matrix */}
              <div className="grid gap-2 text-xs sm:grid-cols-3">
                <div className="rounded-lg border border-border bg-surface-low p-3">
                  <span className="block text-[11px] text-vpay-muted">Người bán</span>
                  <span className="font-semibold text-vpay-ink">
                    {activeIndex === 0
                      ? "Tạo điều khoản & lời mời"
                      : activeIndex === 1
                        ? "Yên tâm đóng gói gửi hàng"
                        : activeIndex === 2
                          ? "Theo dõi trạng thái giao"
                          : "Nhận mở khóa hoàn tất"}
                  </span>
                </div>
                <div className="rounded-lg border border-vpay-emerald/30 bg-vpay-emerald/10 p-3">
                  <span className="block text-[11px] text-vpay-emerald-deep">
                    Két bảo chứng VPay
                  </span>
                  <span className="font-semibold text-vpay-ink">
                    {activeIndex === 0
                      ? "Chờ niêm phong"
                      : activeIndex === 3
                        ? "Mở khóa đúng điều kiện"
                        : "Giữ an toàn 100%"}
                  </span>
                </div>
                <div className="rounded-lg border border-border bg-surface-low p-3">
                  <span className="block text-[11px] text-vpay-muted">Người mua</span>
                  <span className="font-semibold text-vpay-ink">
                    {activeIndex === 0
                      ? "Đối chiếu điều khoản"
                      : activeIndex === 1
                        ? "Đã niêm phong bảo chứng"
                        : activeIndex === 2
                          ? "Kiểm tra hàng thực tế"
                          : "Xác nhận / Mở khiếu nại"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-9"
                  disabled={activeIndex === 0}
                  onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                >
                  Bước trước
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-9"
                  disabled={activeIndex === steps.length - 1}
                  onClick={() =>
                    setActiveIndex((i) => Math.min(steps.length - 1, i + 1))
                  }
                >
                  Bước tiếp theo
                </Button>
              </div>
              <div className="flex items-center gap-3">
                <span className="hidden items-center gap-1 text-xs text-vpay-muted sm:inline-flex">
                  <Gavel className="h-3.5 w-3.5 text-vpay-emerald" />
                  Bảo vệ tranh chấp 2 chiều
                </span>
                <Button variant="link" size="sm" className="min-h-9 px-0" asChild>
                  <Link href={VPAY_ROUTES.HOW_IT_WORKS}>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Xem quy trình chi tiết
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
