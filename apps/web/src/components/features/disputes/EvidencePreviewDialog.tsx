"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  ShieldCheck,
} from "lucide-react";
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

  useEffect(() => {
    if (open) {
      setSelectedId(initialItemId ?? items[0]?.id ?? null);
    }
  }, [open, initialItemId, items]);

  const activeItem =
    items.find((i) => i.id === (selectedId ?? initialItemId)) ?? items[0];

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
  const meta = inferEvidenceKind(
    activeItem.name,
    (activeItem as LiveEvidence & { type?: string }).type
  );
  const TypeIcon = meta.icon;

  const submitterLabel =
    activeItem.actor === buyerAddress
      ? "Người mua"
      : activeItem.actor === sellerAddress
        ? "Người bán"
        : truncateMiddle(activeItem.actor, 6, 4);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <Badge
              variant={
                activeItem.actor === buyerAddress ? "destructive" : "emerald"
              }
            >
              Bằng chứng {submitterLabel}
            </Badge>
            <Badge variant="secondary">{meta.label}</Badge>
            <Badge variant="emerald">
              <ShieldCheck className="h-3.5 w-3.5" />
              SHA-256 Verified
            </Badge>
          </div>
          <DialogTitle className="mt-2 break-all">{activeItem.name}</DialogTitle>
          <DialogDescription>
            Nộp bởi {submitterLabel} ({truncateMiddle(activeItem.actor, 6, 4)}) lúc{" "}
            {formatUnixTimestampVi(activeItem.at)}
          </DialogDescription>
        </DialogHeader>

        {/* Live Media Preview Frame */}
        <div className="overflow-hidden rounded-lg border border-border bg-vpay-charcoal text-white">
          {meta.kind === "image" && (
            <div className="flex max-h-[380px] items-center justify-center bg-black/40 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={downloadUrl}
                alt={activeItem.name}
                className="max-h-[350px] w-auto rounded object-contain"
              />
            </div>
          )}

          {meta.kind === "video" && (
            <div className="flex max-h-[380px] items-center justify-center bg-black p-2">
              <video
                src={downloadUrl}
                controls
                className="max-h-[350px] w-full rounded"
              />
            </div>
          )}

          {meta.kind === "pdf" && (
            <div className="flex min-h-[220px] flex-col items-center justify-center p-6 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-vpay-lime/15 text-vpay-lime">
                <TypeIcon className="h-7 w-7" />
              </div>
              <p className="mt-3 text-sm font-semibold text-white">
                {activeItem.name}
              </p>
              <p className="mt-1 text-xs text-white/70">
                Tài liệu PDF được lưu trữ an toàn và đối soát SHA-256 trên máy chủ VPay.
              </p>
              <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 font-mono-tabular text-[11px] text-vpay-emerald-soft">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Khớp mã băm SHA-256 khi tải xuống
              </div>
            </div>
          )}
        </div>

        {/* SHA-256 Digest & Download */}
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface-low p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
              Mã băm SHA-256 bất biến
            </div>
            <code className="block truncate font-mono-tabular text-xs font-medium text-vpay-ink">
              {activeItem.hash}
            </code>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleCopyHash(activeItem.hash)}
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
            <Button type="button" variant="accent" size="sm" asChild>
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
                  onClick={() => setSelectedId(item.id)}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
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
