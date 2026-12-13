"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  Package,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Ticket,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Cuboid3D } from "@/components/features/landing/Cuboid3D";
import { formatDurationVi } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

const INITIAL_SECONDS = 71 * 3600 + 42 * 60 + 18;

type PreviewScenario = "inspecting" | "released" | "disputed";

function formatTimer(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}h ${pad(m)}m ${pad(s)}s`;
}

export function HeroEscrowPreview({
  inspectionSeconds = 259200,
}: {
  inspectionSeconds?: number;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [secondsLeft, setSecondsLeft] = useState(INITIAL_SECONDS);
  const [scenario, setScenario] = useState<PreviewScenario>("inspecting");
  const [orbitYaw, setOrbitYaw] = useState(-32);
  const [orbitPitch, setOrbitPitch] = useState(-18);
  const [autoRotate, setAutoRotate] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    if (mq.matches) setAutoRotate(false);
    const onChange = () => {
      setReducedMotion(mq.matches);
      if (mq.matches) setAutoRotate(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (reducedMotion) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [reducedMotion]);

  useEffect(() => {
    if (!autoRotate || reducedMotion) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      setOrbitYaw((y) => (y + dt * 0.012) % 360);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [autoRotate, reducedMotion]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion || e.pointerType === "touch") return;
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setAutoRotate(false);
    setOrbitYaw(-32 + nx * 46);
    setOrbitPitch(-18 - ny * 18);
  };

  const handleResetView = () => {
    setOrbitYaw(-32);
    setOrbitPitch(-18);
    if (!reducedMotion) setAutoRotate(true);
  };

  const currentStep = scenario === "released" ? 4 : 3;
  const inspectionLabel = formatDurationVi(inspectionSeconds);

  const badgeStatus =
    scenario === "released"
      ? "Released"
      : scenario === "disputed"
        ? "Disputed"
        : "Inspecting";

  // 3D lid elevation & seal appearance react directly to scenario
  const lidLiftY = scenario === "released" ? -92 : scenario === "disputed" ? -56 : -62;
  const lidTiltX = scenario === "released" ? -16 : 0;
  const parcelLiftY = scenario === "released" ? -18 : 6;

  return (
    <div className="relative">
      {/* Floating top & bottom 3D badges (Stitch Light) */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 sm:mb-0 sm:block">
        <div className="z-20 inline-flex items-center gap-2 rounded-lg border border-border bg-surface-lowest px-3 py-1.5 shadow-card sm:absolute sm:-left-3 sm:-top-4">
          <span className="h-2 w-2 rounded-full bg-vpay-emerald" />
          <span className="font-mono-tabular text-xs font-semibold text-vpay-ink">
            #VPAY-VAULT-3D
          </span>
        </div>

        <div className="z-20 hidden items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-primary-foreground shadow-elevated sm:absolute sm:-bottom-3 sm:-right-2 sm:inline-flex">
          <ShieldCheck className="h-4 w-4 text-vpay-lime" />
          <span className="text-xs font-semibold">
            Bảo chứng hai chiều • Khóa an toàn
          </span>
        </div>
      </div>

      <Card className="relative overflow-hidden rounded-2xl border-border/90 bg-surface-lowest shadow-elevated">
        <CardContent className="space-y-4 p-5 sm:p-6">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                Mô hình két bảo chứng 3D
              </span>
              <p className="text-sm font-bold text-vpay-ink">
                MacBook Pro 14 M3 Pro • Đã xác minh hai bên
              </p>
            </div>
            <StatusBadge status={badgeStatus} />
          </div>

          {/* Interactive 3D Isometric Escrow Vault Stage */}
          <div
            ref={stageRef}
            onPointerMove={handlePointerMove}
            className="relative h-60 w-full overflow-hidden rounded-xl border border-border bg-surface-low sm:h-64"
            style={{ perspective: "950px" }}
          >
            {/* Ambient radial glow matching Stitch Light */}
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute left-1/2 top-1/2 h-48 w-48 -translate-x-1/2 -translate-y-1/2 rounded-full blur-2xl transition-colors duration-300 motion-reduce:transition-none",
                scenario === "released"
                  ? "bg-vpay-emerald/25"
                  : scenario === "disputed"
                    ? "bg-vpay-danger/20"
                    : "bg-vpay-lime/35"
              )}
            />

            {/* Subtle architectural floor grid */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-surface-container/80 to-transparent"
            />

            {/* 3D Controls Overlay */}
            <div className="absolute right-2.5 top-2.5 z-20 flex items-center gap-1.5">
              {!reducedMotion && (
                <button
                  type="button"
                  onClick={() => setAutoRotate((v) => !v)}
                  aria-label={autoRotate ? "Tạm dừng xoay 3D" : "Tiếp tục xoay 3D"}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface-lowest/90 text-vpay-ink shadow-sm backdrop-blur-sm transition-colors hover:bg-surface-lowest"
                >
                  {autoRotate ? (
                    <Pause className="h-4 w-4" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={handleResetView}
                aria-label="Đặt lại góc nhìn 3D"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface-lowest/90 text-vpay-ink shadow-sm backdrop-blur-sm transition-colors hover:bg-surface-lowest"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>

            <div className="pointer-events-none absolute left-3 top-3 z-20 hidden items-center gap-1.5 rounded-lg border border-border bg-surface-lowest/90 px-2.5 py-1 text-[11px] font-semibold text-vpay-muted backdrop-blur-sm sm:inline-flex">
              <span>Di chuột để xoay 3D</span>
            </div>

            {/* 3D Center Origin */}
            <div
              className="pointer-events-none absolute left-1/2 top-[56%] h-0 w-0"
              style={{
                transformStyle: "preserve-3d",
                transform: `rotateX(${orbitPitch}deg) rotateY(${orbitYaw}deg)`,
              }}
            >
              {/* Pedestal Base */}
              <Cuboid3D
                width={172}
                height={18}
                depth={172}
                style={{ transform: "translateY(56px)" }}
                faceClassName="bg-primary border-white/15"
                topClassName="bg-primary/95 border-vpay-lime/50"
                sideClassName="bg-vpay-charcoal border-white/10"
              />

              {/* Lime Accent Deck Ring */}
              <Cuboid3D
                width={148}
                height={6}
                depth={148}
                style={{ transform: "translateY(43px)" }}
                faceClassName="bg-vpay-lime/80 border-vpay-lime-ink/20"
                topClassName="bg-vpay-lime border-vpay-lime-ink/20"
                sideClassName="bg-vpay-lime-container border-vpay-lime-ink/20"
              />

              {/* Inner Protected Parcel Core */}
              <Cuboid3D
                width={66}
                height={52}
                depth={66}
                style={{
                  transform: `translateY(${parcelLiftY}px)`,
                  transition: reducedMotion ? "none" : "transform 450ms ease",
                }}
                faceClassName={cn(
                  "flex items-center justify-center border-white/30",
                  scenario === "released"
                    ? "bg-vpay-emerald text-white"
                    : scenario === "disputed"
                      ? "bg-vpay-danger text-white"
                      : "bg-primary text-vpay-lime"
                )}
                topClassName={cn(
                  "border-white/30",
                  scenario === "released"
                    ? "bg-vpay-emerald"
                    : scenario === "disputed"
                      ? "bg-vpay-danger"
                      : "bg-vpay-charcoal"
                )}
                sideClassName={cn(
                  "border-white/20",
                  scenario === "released"
                    ? "bg-vpay-emerald-deep"
                    : scenario === "disputed"
                      ? "bg-vpay-danger"
                      : "bg-primary"
                )}
              >
                <Package className="h-5 w-5" />
              </Cuboid3D>

              {/* Outer Glass Escrow Vault Enclosure */}
              <Cuboid3D
                width={118}
                height={104}
                depth={118}
                style={{ transform: "translateY(-8px)" }}
                faceClassName={cn(
                  "backdrop-blur-[2px] transition-colors duration-300",
                  scenario === "released"
                    ? "bg-vpay-emerald-soft/25 border-vpay-emerald/50"
                    : scenario === "disputed"
                      ? "bg-vpay-danger-soft/35 border-vpay-danger/60"
                      : "bg-surface-lowest/35 border-vpay-emerald/45"
                )}
                topClassName="bg-transparent border-transparent"
                sideClassName={cn(
                  "backdrop-blur-[2px] transition-colors duration-300",
                  scenario === "released"
                    ? "bg-vpay-emerald-soft/20 border-vpay-emerald/45"
                    : scenario === "disputed"
                      ? "bg-vpay-danger-soft/30 border-vpay-danger/55"
                      : "bg-surface-low/35 border-vpay-emerald/40"
                )}
              />

              {/* Articulated Vault Top Lid (Lifts & tilts when unlocked!) */}
              <Cuboid3D
                width={126}
                height={10}
                depth={126}
                style={{
                  transform: `translateY(${lidLiftY}px) rotateX(${lidTiltX}deg)`,
                  transition: reducedMotion ? "none" : "transform 450ms ease",
                }}
                faceClassName={cn(
                  "border-white/30",
                  scenario === "released"
                    ? "bg-vpay-emerald"
                    : scenario === "disputed"
                      ? "bg-vpay-danger"
                      : "bg-primary"
                )}
                topClassName={cn(
                  "border-white/40",
                  scenario === "released"
                    ? "bg-vpay-lime"
                    : scenario === "disputed"
                      ? "bg-vpay-danger"
                      : "bg-vpay-charcoal"
                )}
                sideClassName="bg-primary border-white/20"
              />
            </div>

            {/* Bottom status strip inside 3D stage */}
            <div className="pointer-events-none absolute inset-x-3 bottom-2.5 z-20 flex items-center justify-between gap-2">
              <Badge
                variant={
                  scenario === "released"
                    ? "emerald"
                    : scenario === "disputed"
                      ? "destructive"
                      : "accent"
                }
              >
                {scenario === "released" ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" />
                    Nắp bảo chứng đã mở khóa
                  </>
                ) : scenario === "disputed" ? (
                  <>
                    <AlertTriangle className="h-3 w-3" />
                    Niêm phong đóng băng
                  </>
                ) : (
                  <>
                    <Lock className="h-3 w-3" />
                    Két bảo chứng đang khóa
                  </>
                )}
              </Badge>
              <span className="font-mono-tabular rounded-lg border border-border bg-surface-lowest/90 px-2 py-0.5 text-[11px] font-semibold text-vpay-ink backdrop-blur-sm">
                Bước {currentStep} / 4
              </span>
            </div>
          </div>

          {/* 4-Step Progress + Live Inspection Timer */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-4 gap-1.5">
              {[1, 2, 3, 4].map((step) => {
                const isDone = step < currentStep || scenario === "released";
                const isCurrent = step === currentStep && scenario !== "released";
                return (
                  <div
                    key={step}
                    className={
                      isDone
                        ? "h-2 rounded-full bg-vpay-emerald transition-colors motion-reduce:transition-none"
                        : isCurrent
                          ? scenario === "disputed"
                            ? "h-2 rounded-full bg-vpay-danger"
                            : "h-2 animate-pulse rounded-full bg-vpay-lime-container motion-reduce:animate-none"
                          : "h-2 rounded-full bg-surface-container-high"
                    }
                  />
                );
              })}
            </div>

            <div className="flex items-start gap-3 rounded-xl bg-surface-low p-3">
              <div
                className={
                  scenario === "released"
                    ? "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-vpay-emerald text-white"
                    : scenario === "disputed"
                      ? "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-vpay-danger text-white"
                      : "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-vpay-lime text-vpay-lime-ink"
                }
              >
                {scenario === "released" ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : scenario === "disputed" ? (
                  <AlertTriangle className="h-4 w-4" />
                ) : (
                  <Clock className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-vpay-ink">
                  {scenario === "released"
                    ? "Người mua xác nhận hài lòng — Hoàn tất giao dịch"
                    : scenario === "disputed"
                      ? "Khiếu nại đang được giữ nguyên trạng thái bảo chứng"
                      : `Đang trong thời gian ${inspectionLabel}`}
                </p>
                <p className="mt-0.5 text-xs text-vpay-muted">
                  {scenario === "released"
                    ? "Điều khoản đã hoàn tất trọn vẹn, quyền lợi giao dịch được mở khóa."
                    : scenario === "disputed"
                      ? "Hai bên gửi ảnh/video bằng chứng toàn vẹn để Hội đồng Cộng đồng & Trọng tài viên xem xét công bằng."
                      : "Người mua kiểm tra hàng thực tế trước khi bấm xác nhận hoàn tất:"}
                </p>
                {scenario === "inspecting" && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className="font-mono-tabular rounded border border-border bg-surface-lowest px-2 py-0.5 text-xs font-bold text-vpay-ink">
                      {formatTimer(secondsLeft)}
                    </span>
                    <span className="text-[11px] text-vpay-muted">
                      Bảo vệ 2 chiều xuyên suốt thời gian kiểm tra
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <SegmentedTabs<PreviewScenario>
              ariaLabel="Thử tương tác 3D các trạng thái giao dịch"
              size="sm"
              value={scenario}
              onValueChange={setScenario}
              items={[
                { value: "inspecting", label: "Đang hậu kiểm" },
                { value: "released", label: "Mở khóa" },
                { value: "disputed", label: "Khiếu nại" },
              ]}
              className="w-full"
            />
            <Button variant="outline" size="sm" className="min-h-9 w-full" asChild>
              <Link href={VPAY_ROUTES.JOIN_ROOT}>
                <Ticket className="h-3.5 w-3.5" />
                Thử tham gia bằng mã mời thực tế
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
