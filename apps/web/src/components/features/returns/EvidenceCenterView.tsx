"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileText,
  Film,
  Image as ImageIcon,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EvidencePreviewDialog, inferEvidenceKind } from "@/components/features/disputes/EvidencePreviewDialog";
import { DisputeSubNav } from "@/components/features/returns/DisputeSubNav";
import { StateDisplay } from "@/components/shared/StateDisplay";
import {
  ACCEPTED_EVIDENCE_MIME_TYPES,
  MAX_EVIDENCE_BYTES,
  canUploadEvidence,
  fileToBase64,
  getErrorMessage,
  getPartyRoleLabel,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";

interface EvidenceCenterViewProps {
  disputeId: string;
}

export function EvidenceCenterView({ disputeId }: EvidenceCenterViewProps) {
  const { user } = useAccount();
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    disputeId,
    12000
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [senderFilter, setSenderFilter] = useState<"ALL" | "BUYER" | "SELLER">(
    "ALL"
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<{
    id: string;
    hash: string;
    name: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);

  const filteredEvidence = useMemo(() => {
    if (!order) return [];
    return order.evidence.filter((ev) => {
      if (senderFilter === "BUYER") return ev.actor === order.buyer;
      if (senderFilter === "SELLER") return ev.actor === order.seller;
      return true;
    });
  }, [order, senderFilter]);

  if (loading) return <StateDisplay variant="loading" />;

  if (error || !order) {
    return (
      <StateDisplay
        variant={
          errorStatus === 403
            ? "forbidden"
            : errorStatus === 404
              ? "not_found"
              : "error"
        }
        description={error ?? undefined}
        onAction={() => void refresh()}
      />
    );
  }

  const wallet = walletForDeal(user, order);
  const eligibleToUpload = canUploadEvidence(order, wallet ?? "");

  const handleFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadError(null);
    setUploadSuccess(null);

    if (
      !(ACCEPTED_EVIDENCE_MIME_TYPES as readonly string[]).includes(file.type)
    ) {
      setUploadError(
        "Chỉ hỗ trợ định dạng PNG, JPEG, PDF hoặc WebM (kiểm tra magic bytes trên máy chủ)."
      );
      return;
    }

    if (file.size > MAX_EVIDENCE_BYTES) {
      setUploadError("Kích thước tệp vượt quá giới hạn 5 MiB (5.242.880 bytes).");
      return;
    }

    setUploading(true);
    try {
      const base64 = await fileToBase64(file);
      const res = await escrowService.uploadEvidence(order.id, {
        name: file.name.slice(0, 120),
        type: file.type,
        base64,
      });
      setUploadSuccess({ id: res.id, hash: res.hash, name: file.name });
      await refresh();
    } catch (err) {
      setUploadError(
        getErrorMessage(err, "Không thể tải tệp chứng cứ lên máy chủ.")
      );
    } finally {
      setUploading(false);
    }
  };

  const handleCopyHash = async (id: string, hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="space-y-6">
      <DisputeSubNav order={order} currentScreenLabel="Trung tâm bằng chứng" />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Upload Column */}
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <UploadCloud className="h-4 w-4 text-vpay-emerald" />
              Nộp chứng cứ SHA-256
            </CardTitle>
            <CardDescription>
              Chấp nhận PNG, JPEG, PDF, WebM • Tối đa 5 MiB/tệp • Tối đa 32 tệp mỗi bên.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!eligibleToUpload ? (
              <Alert>
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Không thể tải thêm chứng cứ</AlertTitle>
                <AlertDescription>
                  Giao dịch đã tất toán hoặc tài khoản của bạn chưa đủ điều kiện nộp
                  chứng cứ ở giai đoạn hiện tại.
                </AlertDescription>
              </Alert>
            ) : (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,application/pdf,video/webm"
                  onChange={handleFileSelected}
                  className="hidden"
                />

                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border bg-surface-low/50 p-6 text-center transition-colors hover:border-primary hover:bg-surface-lowest disabled:opacity-50"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-vpay-emerald/10 text-vpay-emerald">
                    <UploadCloud className="h-5 w-5" />
                  </div>
                  <div className="text-sm font-semibold text-vpay-ink">
                    {uploading
                      ? "Đang mã hóa & tính SHA-256..."
                      : "Chọn tệp để tải lên"}
                  </div>
                  <div className="text-xs text-vpay-muted">
                    PNG, JPG, PDF, WebM (≤ 5 MiB)
                  </div>
                </button>
              </>
            )}

            {uploadError && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Tải lên thất bại</AlertTitle>
                <AlertDescription>{uploadError}</AlertDescription>
              </Alert>
            )}

            {uploadSuccess && (
              <Alert variant="emerald">
                <CheckCircle2 className="h-4 w-4" />
                <AlertTitle>Đã lưu chứng cứ: {uploadSuccess.name}</AlertTitle>
                <AlertDescription className="mt-1 space-y-1">
                  <div className="text-xs">SHA-256 bất biến:</div>
                  <code className="block break-all font-mono-tabular text-[11px]">
                    {uploadSuccess.hash}
                  </code>
                </AlertDescription>
              </Alert>
            )}

            <div className="rounded-lg border border-border bg-surface-low p-3 text-xs text-vpay-muted">
              <div className="flex items-center gap-1.5 font-semibold text-vpay-ink">
                <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                Xác thực toàn vẹn SHA-256
              </div>
              <p className="mt-1 leading-relaxed">
                Máy chủ kiểm tra magic-bytes thực tế của tệp, tính mã băm SHA-256
                và đối chiếu lại mỗi khi Trọng tài hoặc các bên tải xuống.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Evidence Gallery / Table */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <CardTitle className="text-base">
                Kho chứng cứ đã nộp ({order.evidence.length})
              </CardTitle>
              <CardDescription>
                Nhấn Xem để mở trình xem trực tiếp hoặc tải về bản gốc kèm kiểm tra SHA-256.
              </CardDescription>
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-border bg-surface-low p-1">
              {(
                [
                  { id: "ALL", label: "Tất cả" },
                  { id: "BUYER", label: "Người mua" },
                  { id: "SELLER", label: "Người bán" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSenderFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    senderFilter === tab.id
                      ? "bg-primary text-vpay-lime"
                      : "text-vpay-muted hover:text-vpay-ink"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </CardHeader>

          <CardContent className="space-y-3">
            {filteredEvidence.length === 0 ? (
              <StateDisplay
                variant="empty"
                compact
                title="Chưa có chứng cứ trong mục này"
                description="Hãy chọn tệp PNG, JPEG, PDF hoặc WebM (≤ 5 MiB) để bổ sung bằng chứng vào hồ sơ."
              />
            ) : (
              filteredEvidence.map((ev) => {
                const kindMeta = inferEvidenceKind(
                  ev.name,
                  (ev as typeof ev & { type?: string }).type
                );
                const Icon =
                  kindMeta.kind === "video"
                    ? Film
                    : kindMeta.kind === "pdf"
                      ? FileText
                      : ImageIcon;
                const downloadUrl = escrowService.getEvidenceDownloadUrl(
                  order.id,
                  ev.id
                );

                return (
                  <div
                    key={ev.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface-lowest p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            ev.actor === order.buyer ? "destructive" : "emerald"
                          }
                        >
                          {getPartyRoleLabel(ev.actor, order)}
                        </Badge>
                        <Badge variant="outline">{kindMeta.label}</Badge>
                        <span className="font-mono-tabular text-[11px] text-vpay-muted">
                          {formatUnixTimestampVi(ev.at)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-sm font-semibold text-vpay-ink">
                        <Icon className="h-4 w-4 shrink-0 text-vpay-emerald" />
                        <span className="truncate">{ev.name}</span>
                      </div>

                      <div className="flex items-center gap-2 text-xs text-vpay-muted">
                        <code className="truncate font-mono-tabular">
                          SHA-256: {truncateMiddle(ev.hash, 14, 12)}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyHash(ev.id, ev.hash)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-surface-low hover:text-vpay-ink"
                        >
                          {copiedId === ev.id ? (
                            <>
                              <Check className="h-3 w-3 text-vpay-emerald" />
                              Đã chép
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Chép
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setPreviewId(ev.id);
                          setPreviewOpen(true);
                        }}
                      >
                        <Eye className="h-4 w-4" />
                        Xem
                      </Button>
                      <Button type="button" variant="secondary" size="sm" asChild>
                        <a href={downloadUrl} download={ev.name}>
                          <Download className="h-4 w-4" />
                          Tải về
                        </a>
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      <EvidencePreviewDialog
        dealId={order.id}
        items={order.evidence}
        buyerAddress={order.buyer}
        sellerAddress={order.seller}
        initialItemId={previewId}
        open={previewOpen}
        onOpenChange={setPreviewOpen}
      />
    </div>
  );
}
