"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ShieldCheck,
  ShieldX,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { escrowService } from "@/services/escrow.service";
import type { LiveEvidence } from "@/types/vpay";

interface EvidencePreviewDialogProps {
  dealId: string;
  items: LiveEvidence[];
  buyerAddress?: string | null;
  sellerAddress?: string;
  initialItemId?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type VerifyState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "match"; computedHex: string }
  | { status: "mismatch"; computedHex: string }
  | { status: "error"; message: string };

export function inferEvidenceKind(name: string, mime?: string) {
  const lower = (mime || name).toLowerCase();
  if (lower.includes("webm") || lower.includes("video")) {
    return { kind: "video" as const, label: "Video WebM", icon: Film };
  }
  if (lower.includes("pdf") || name.toLowerCase().endsWith(".pdf")) {
    return { kind: "pdf" as const, label: "Tài liệu PDF", icon: FileText };
  }
  return { kind: "image" as const, label: "Hình ảnh PNG/JPEG", icon: ImageIcon };
}

function bufferToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
}

export function EvidencePreviewDialog({
  dealId,
  items,
  buyerAddress,
  sellerAddress,
  initialItemId,
  open,
  onOpenChange,
}: EvidencePreviewDialogProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    initialItemId ?? null
  );
  const [copiedHash, setCopiedHash] = useState(false);
  const [verifyState, setVerifyState] = useState<VerifyState>({ status: "idle" });
  const [mediaFailed, setMediaFailed] = useState(false);
  const [mediaRetryKey, setMediaRetryKey] = useState(0);

  useEffect(() => {
    if (open) {
      setSelectedId(initialItemId ?? items[0]?.id ?? null);
    }
  }, [open, initialItemId, items]);

  const activeItem =
    items.find((i) => i.id === (selectedId ?? initialItemId)) ?? items[0];

  useEffect(() => {
    setVerifyState({ status: "idle" });
    setMediaFailed(false);
    setMediaRetryKey(0);
  }, [activeItem?.id, open]);

  const handleCopyHash = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  if (!activeItem) return null;

  const downloadUrl = escrowService.getEvidenceDownloadUrl(dealId, activeItem.id);
  const previewSrc =
    mediaRetryKey > 0 ? `${downloadUrl}?retry=${mediaRetryKey}` : downloadUrl;
  const meta = inferEvidenceKind(
    activeItem.name,
    (activeItem as LiveEvidence & { type?: string }).type
  );

  const submitterLabel =
    activeItem.actor === buyerAddress
      ? "Người mua"
      : activeItem.actor === sellerAddress
        ? "Người bán"
        : truncateMiddle(activeItem.actor, 6, 4);

  const handleVerifyIntegrity = async () => {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
      setVerifyState({
        status: "error",
        message: "Trình duyệt hiện tại không hỗ trợ Web Crypto SHA-256.",
      });
      return;
    }

    setVerifyState({ status: "checking" });
    try {
      const response = await fetch(downloadUrl, { credentials: "include" });
      if (!response.ok) {
        throw new Error(`Không thể tải tệp để kiểm tra (HTTP ${response.status}).`);
      }
      const buffer = await response.arrayBuffer();
      const digest = await subtle.digest("SHA-256", buffer);
      const computedHex = bufferToHex(digest).toLowerCase();
      const expectedHex = activeItem.hash.trim().toLowerCase();

      if (computedHex === expectedHex) {
        setVerifyState({ status: "match", computedHex });
      } else {
        setVerifyState({ status: "mismatch", computedHex });
      }
    } catch (err) {
      setVerifyState({
        status: "error",
        message:
          err instanceof Error
            ? err.message
            : "Không thể kiểm tra toàn vẹn tệp bằng chứng.",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-8">
            <Badge
              variant={
                activeItem.actor === buyerAddress ? "destructive" : "emerald"
              }
            >
              Bằng chứng {submitterLabel}
            </Badge>
            <Badge variant="secondary">{meta.label}</Badge>
            {verifyState.status === "match" && (
              <Badge variant="emerald">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Khớp SHA-256
              </Badge>
            )}
            {verifyState.status === "mismatch" && (
              <Badge variant="destructive">
                <ShieldX className="h-3.5 w-3.5" />
                Không khớp SHA-256
              </Badge>
            )}
            {verifyState.status === "idle" && (
              <Badge variant="outline">Chưa kiểm tra toàn vẹn</Badge>
            )}
          </div>
          <DialogTitle className="mt-2 break-all">{activeItem.name}</DialogTitle>
          <DialogDescription>
            Nộp bởi {submitterLabel} ({truncateMiddle(activeItem.actor, 6, 4)}) lúc{" "}
            {formatUnixTimestampVi(activeItem.at)}
          </DialogDescription>
        </DialogHeader>

        {/* Live Media Preview Frame */}
        <div className="overflow-hidden rounded-lg border border-border bg-vpay-charcoal text-white">
          {mediaFailed ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 p-6 text-center">
              <AlertTriangle className="h-8 w-8 text-amber-400" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-white">
                  Không thể hiển thị bản xem trước trực tiếp
                </p>
                <p className="text-xs text-white/75">
                  Tệp có thể đang bị gián đoạn kết nối hoặc trình duyệt không hỗ trợ phát trực tiếp định dạng này.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-9 border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                  onClick={() => {
                    setMediaFailed(false);
                    setMediaRetryKey((k) => k + 1);
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Thử tải lại
                </Button>
                <Button type="button" size="sm" variant="accent" className="min-h-9" asChild>
                  <a href={downloadUrl} download={activeItem.name}>
                    <Download className="h-3.5 w-3.5" />
                    Tải về máy
                  </a>
                </Button>
              </div>
            </div>
          ) : (
            <>
              {meta.kind === "image" && (
                <div className="flex max-h-[380px] items-center justify-center bg-black/40 p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewSrc}
                    alt={activeItem.name}
                    onError={() => setMediaFailed(true)}
                    className="max-h-[350px] w-auto rounded object-contain"
                  />
                </div>
              )}

              {meta.kind === "video" && (
                <div className="flex max-h-[380px] items-center justify-center bg-black p-2">
                  <video
                    src={previewSrc}
                    controls
                    onError={() => setMediaFailed(true)}
                    className="max-h-[350px] w-full rounded"
                  />
                </div>
              )}

              {meta.kind === "pdf" && (
                <div className="flex flex-col bg-surface-low text-vpay-ink">
                  <iframe
                    src={previewSrc}
                    title={`Xem trước PDF: ${activeItem.name}`}
                    onError={() => setMediaFailed(true)}
                    className="h-[360px] w-full bg-white"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-vpay-charcoal px-4 py-2.5 text-xs text-white/80">
                    <span>
                      Nếu trình duyệt chặn xem trước PDF nhúng, hãy bấm &ldquo;Tải về&rdquo; và đối chiếu toàn vẹn bên dưới.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-9 border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                      asChild
                    >
                      <a href={downloadUrl} download={activeItem.name}>
                        <Download className="h-3.5 w-3.5" />
                        Tải PDF
                      </a>
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Integrity Verification Result */}
        {verifyState.status === "match" && (
          <Alert variant="emerald">
            <CheckCircle2 className="h-4 w-4" />
            <AlertTitle>Khớp hoàn toàn mã băm SHA-256</AlertTitle>
            <AlertDescription className="space-y-1 text-xs">
              <p>
                Trình duyệt đã tải tệp và tính lại SHA-256 khớp 100% với mã băm bất biến đã lưu.
              </p>
              <code className="block break-all font-mono-tabular text-[11px]">
                {verifyState.computedHex}
              </code>
            </AlertDescription>
          </Alert>
        )}

        {verifyState.status === "mismatch" && (
          <Alert variant="destructive">
            <ShieldX className="h-4 w-4" />
            <AlertTitle>Cảnh báo: Không khớp mã băm SHA-256</AlertTitle>
            <AlertDescription className="space-y-1 text-xs">
              <p>
                Mã SHA-256 tính từ tệp vừa tải khác với mã đã ghi nhận ban đầu.
              </p>
              <div className="break-all font-mono-tabular text-[11px]">
                <div>Kỳ vọng: {activeItem.hash}</div>
                <div>Thực tế: {verifyState.computedHex}</div>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {verifyState.status === "error" && (
          <Alert variant="warning">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Không thể hoàn tất kiểm tra SHA-256</AlertTitle>
            <AlertDescription className="text-xs">
              {verifyState.message}
            </AlertDescription>
          </Alert>
        )}

        {/* SHA-256 Digest & Integrity Check & Download */}
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface-low p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
              Mã băm SHA-256 bất biến
            </div>
            <code className="block truncate font-mono-tabular text-xs font-medium text-vpay-ink">
              {activeItem.hash}
            </code>
          </div>
          <div className="flex flex-wrap shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9"
              disabled={verifyState.status === "checking"}
              onClick={() => void handleVerifyIntegrity()}
            >
              {verifyState.status === "checking" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-vpay-emerald" />
              )}
              Kiểm tra toàn vẹn
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9"
              onClick={() => void handleCopyHash(activeItem.hash)}
            >
              {copiedHash ? (
                <>
                  <Check className="h-3.5 w-3.5 text-vpay-emerald" />
                  Đã chép
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Chép Hash
                </>
              )}
            </Button>
            <Button type="button" variant="accent" size="sm" className="min-h-9" asChild>
              <a href={downloadUrl} download={activeItem.name}>
                <Download className="h-3.5 w-3.5" />
                Tải về
              </a>
            </Button>
          </div>
        </div>

        {/* Switcher when multiple items */}
        {items.length > 1 && (
          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
            {items.map((item) => {
              const isSelected = item.id === activeItem.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedId(item.id)}
                  className={`min-h-9 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    isSelected
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-surface-lowest text-vpay-muted hover:text-vpay-ink"
                  }`}
                >
                  {item.name}
                </button>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
