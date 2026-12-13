"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  EyeOff,
  FileText,
  Film,
  Image as ImageIcon,
  Maximize2,
  RefreshCw,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { inferEvidenceKind } from "@/components/features/disputes/EvidencePreviewDialog";
import { formatUnixTimestampVi } from "@/lib/formatters";
import { escrowService } from "@/services/escrow.service";
import { cn } from "@/lib/utils";
import type { JuryCourtroomEvidenceDTO } from "@/types/vpay";

interface JuryEvidenceViewerProps {
  caseId: string;
  evidence: JuryCourtroomEvidenceDTO[];
  watermarkText: string;
}

const REGION_LABELS: Record<string, string> = {
  FACE: "Đã che khuôn mặt",
  PHONE: "Đã che SĐT",
  ADDRESS: "Đã che địa chỉ",
  ID_CARD: "Đã che CCCD",
  NAME: "Đã che họ tên",
};

export function JuryEvidenceViewer({
  caseId,
  evidence,
  watermarkText,
}: JuryEvidenceViewerProps) {
  const [selectedId, setSelectedId] = useState<string>(
    evidence[0]?.id ?? ""
  );
  const [zoom, setZoom] = useState<1 | 1.5 | 2>(1);
  const [showWatermark, setShowWatermark] = useState(true);
  const [mediaFailed, setMediaFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const activeItem =
    evidence.find((e) => e.id === selectedId) ?? evidence[0];

  useEffect(() => {
    setMediaFailed(false);
    setRetryKey(0);
  }, [activeItem?.id]);

  if (evidence.length === 0 || !activeItem) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-low text-vpay-muted">
            <ImageIcon className="h-6 w-6" />
          </div>
          <p className="mt-3 text-sm font-semibold text-vpay-ink">
            Chưa có tệp chứng cứ đính kèm
          </p>
          <p className="mt-1 max-w-md text-xs text-vpay-muted">
            Hai bên chưa tải lên hình ảnh/video bổ sung. Vui lòng xem xét dựa
            trên điều khoản giao dịch và tường trình đã được ẩn danh hóa.
          </p>
        </CardContent>
      </Card>
    );
  }

  const mediaMeta = inferEvidenceKind(activeItem.name, activeItem.type);
  const baseUrl = escrowService.jury.getJuryEvidenceUrl(caseId, activeItem.id);
  const fileUrl = retryKey > 0 ? `${baseUrl}?retry=${retryKey}` : baseUrl;
  const blurredRegions = activeItem.redactionMeta?.blurredRegions ?? [];
  const effectiveWatermark =
    activeItem.redactionMeta?.watermark || watermarkText || "CHỨNG CỨ MẬT - VPAY JURY";

  const cycleZoom = () => {
    setZoom((prev) => (prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1));
  };

  return (
    <Card className="overflow-hidden border-border shadow-card">
      <CardHeader className="border-b border-border/70 bg-surface-low/40 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <EyeOff className="h-4 w-4 text-vpay-emerald" />
              Hồ sơ chứng cứ ẩn danh ({evidence.length} tệp)
            </CardTitle>
            <p className="mt-0.5 text-xs text-vpay-muted">
              Thông tin nhạy cảm được che mờ trên khung hình • Chế độ xem bảo mật chống sao chép
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 px-2.5 text-xs"
              onClick={() => setZoom((z) => (z > 1 ? 1 : 1.5))}
              disabled={mediaMeta.kind !== "image"}
              aria-label={zoom > 1 ? "Thu nhỏ ảnh về 1x" : "Phóng to ảnh 1.5x"}
            >
              {zoom > 1 ? (
                <>
                  <ZoomOut className="h-3.5 w-3.5" />
                  Thu về 1x
                </>
              ) : (
                <>
                  <ZoomIn className="h-3.5 w-3.5" />
                  Phóng to soi chi tiết
                </>
              )}
            </Button>

            {mediaMeta.kind === "image" && (
              <Button
                type="button"
                variant={zoom === 2 ? "accent" : "outline"}
                size="sm"
                className="h-9 px-2.5 font-mono-tabular text-xs"
                onClick={cycleZoom}
                aria-label={`Chuyển mức phóng đại ảnh, hiện tại ${zoom}x`}
              >
                <Maximize2 className="h-3.5 w-3.5" />
                {zoom}x
              </Button>
            )}

            <Button
              type="button"
              variant={showWatermark ? "secondary" : "outline"}
              size="sm"
              aria-pressed={showWatermark}
              className="h-9 px-2.5 text-xs"
              onClick={() => setShowWatermark((prev) => !prev)}
            >
              {showWatermark ? "Đang bật dấu mật" : "Đã dịu dấu mật"}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        {/* Evidence Thumbnail/Item Selector */}
        {evidence.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {evidence.map((item, idx) => {
              const kind = inferEvidenceKind(item.name, item.type);
              const Icon = kind.icon;
              const isSelected = item.id === activeItem.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedId(item.id);
                    setZoom(1);
                  }}
                  className={cn(
                    "inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
                    isSelected
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-surface-lowest text-vpay-ink hover:bg-surface-low"
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="max-w-[140px] truncate">
                    #{idx + 1} {item.name}
                  </span>
                  <Badge
                    variant={
                      item.submittedByRole === "BUYER" ? "warning" : "emerald"
                    }
                    className="px-1.5 py-0 text-[10px]"
                  >
                    {item.submittedByRole === "BUYER"
                      ? "Bên mua"
                      : item.submittedByRole === "SELLER"
                        ? "Bên bán"
                        : "Hồ sơ"}
                  </Badge>
                </button>
              );
            })}
          </div>
        )}

        {/* Active Item Metadata */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-vpay-muted">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              {activeItem.submittedByRole === "BUYER"
                ? "Chứng cứ do Người mua ẩn danh nộp"
                : activeItem.submittedByRole === "SELLER"
                  ? "Chứng cứ do Người bán ẩn danh nộp"
                  : "Chứng cứ giao dịch"}
            </Badge>
            <span>Nộp lúc {formatUnixTimestampVi(activeItem.at)}</span>
          </div>
          {activeItem.redactionMeta?.piiMaskedCount > 0 && (
            <Badge variant="emerald">
              <ShieldAlert className="h-3 w-3" />
              Đã che mờ {activeItem.redactionMeta.piiMaskedCount} vùng nhạy cảm
            </Badge>
          )}
        </div>

        {/* Redacted & Watermarked Media Viewport */}
        <div
          className="relative overflow-auto rounded-xl border border-border bg-vpay-charcoal select-none"
          onContextMenu={(e) => e.preventDefault()}
        >
          <div
            className="relative mx-auto flex min-h-[280px] max-h-[480px] items-center justify-center p-4 transition-transform duration-200"
            style={{
              transform: mediaMeta.kind === "image" ? `scale(${zoom})` : undefined,
              transformOrigin: "center center",
            }}
          >
            {mediaFailed ? (
              <div className="flex flex-col items-center justify-center gap-2 p-6 text-center text-white">
                <AlertTriangle className="h-7 w-7 text-amber-400" />
                <p className="text-sm font-semibold">
                  Không thể tải tệp chứng cứ trong khung xem bảo mật
                </p>
                <p className="max-w-sm text-xs text-white/75">
                  Vui lòng thử tải lại để kiểm tra kết nối. Để bảo vệ dữ liệu cá nhân,
                  tính năng tải tệp trực tiếp về thiết bị đã được tắt.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-1 min-h-9 border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                  onClick={() => {
                    setMediaFailed(false);
                    setRetryKey((k) => k + 1);
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Thử tải lại
                </Button>
              </div>
            ) : (
              <>
                {mediaMeta.kind === "image" && (
                  /* Relative inline-block anchors PII blur boxes strictly to the rendered image bounds */
                  <div className="relative inline-block max-w-full leading-none">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={fileUrl}
                      alt={`Chứng cứ ẩn danh: ${activeItem.name}`}
                      draggable={false}
                      onError={() => setMediaFailed(true)}
                      className="block max-h-[420px] w-auto max-w-full rounded object-contain pointer-events-none"
                    />
                    {blurredRegions.map((region, idx) => (
                      <div
                        key={`${region.kind}-${idx}`}
                        style={{
                          left: `${region.x}%`,
                          top: `${region.y}%`,
                          width: `${region.w}%`,
                          height: `${region.h}%`,
                        }}
                        className="pointer-events-none absolute z-10 flex items-center justify-center rounded-md border border-white/30 bg-vpay-charcoal/70 backdrop-blur-xl"
                      >
                        <span className="rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-vpay-lime">
                          {REGION_LABELS[region.kind] ?? "Đã che PII"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {mediaMeta.kind === "video" && (
                  <video
                    src={fileUrl}
                    controls
                    controlsList="nodownload"
                    disablePictureInPicture
                    onError={() => setMediaFailed(true)}
                    className="max-h-[420px] w-full rounded"
                  />
                )}

                {mediaMeta.kind === "pdf" && (
                  <div className="flex w-full flex-col items-center justify-center p-4 text-center text-white">
                    <div className="mb-3 flex items-center gap-2 text-xs text-white/80">
                      <FileText className="h-4 w-4 text-vpay-lime" />
                      <span>
                        Xem tài liệu PDF trong khung cách ly bảo mật ({activeItem.name})
                      </span>
                    </div>
                    <iframe
                      src={fileUrl}
                      title={`Chứng cứ PDF ẩn danh: ${activeItem.name}`}
                      sandbox="allow-same-origin"
                      onError={() => setMediaFailed(true)}
                      className="h-[340px] w-full max-w-xl rounded bg-white"
                    />
                    <p className="mt-2.5 max-w-md text-[11px] text-white/70">
                      Để chống rò rỉ dữ liệu riêng tư của hai bên, hệ thống tắt nút tải về
                      trực tiếp trong phòng xét xử kín.
                    </p>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Anti-Leak Privacy Watermark Layer */}
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-0 z-20 grid grid-cols-2 gap-6 overflow-hidden p-6 transition-opacity",
              showWatermark ? "opacity-35" : "opacity-15"
            )}
          >
            {[0, 1, 2, 3].map((slot) => (
              <div
                key={slot}
                className="flex -rotate-12 items-center justify-center text-center text-xs font-bold uppercase tracking-widest text-white/80"
              >
                {effectiveWatermark}
              </div>
            ))}
          </div>
        </div>

        {/* Redaction Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-low/60 px-3 py-2 text-[11px] text-vpay-muted">
          <span className="flex items-center gap-1.5">
            <Film className="h-3.5 w-3.5 text-vpay-emerald" />
            Chỉ thành viên Hội đồng đang trong phiên xét xử mới được xem chứng cứ này.
            Quyền xem tự động thu hồi khi hết hạn hoặc khi vụ án kết thúc.
          </span>
          {activeItem.redactionMeta?.categories?.length ? (
            <span>
              Vùng bảo mật: {activeItem.redactionMeta.categories.join(", ")}
            </span>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
