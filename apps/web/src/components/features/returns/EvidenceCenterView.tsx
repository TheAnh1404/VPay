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
  Loader2,
  ShieldCheck,
  UploadCloud,
  XCircle,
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
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/components/ui/toast";
import {
  EvidencePreviewDialog,
  inferEvidenceKind,
} from "@/components/features/disputes/EvidencePreviewDialog";
import { DisputeSubNav } from "@/components/features/returns/DisputeSubNav";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { StateDisplay } from "@/components/shared/StateDisplay";
import {
  ACCEPTED_EVIDENCE_MIME_TYPES,
  MAX_EVIDENCE_BYTES,
  fileToBase64,
  formatBytesVi,
  getErrorMessage,
  getEvidenceUploadEligibility,
  getPartyRoleLabel,
  useLiveOrder,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";

interface EvidenceCenterViewProps {
  disputeId: string;
}

interface UploadQueueItem {
  localId: string;
  name: string;
  size: number;
  status: "queued" | "reading" | "uploading" | "done" | "error";
  progress: number;
  hash?: string;
  error?: string;
}

const MAX_FILES_PER_PARTY = 32;

function resolveMimeType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".webm")) return "video/webm";
  return "";
}

export function EvidenceCenterView({ disputeId }: EvidenceCenterViewProps) {
  const { pushToast } = useToast();
  const { user } = useAccount();
  const { order, loading, error, errorStatus, refresh } = useLiveOrder(
    disputeId,
    12000
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [senderFilter, setSenderFilter] = useState<"ALL" | "BUYER" | "SELLER">(
    "ALL"
  );
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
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

  const counts = useMemo(() => {
    if (!order) return { all: 0, buyer: 0, seller: 0 };
    let buyer = 0;
    let seller = 0;
    for (const ev of order.evidence) {
      if (ev.actor === order.buyer) buyer += 1;
      else if (ev.actor === order.seller) seller += 1;
    }
    return { all: order.evidence.length, buyer, seller };
  }, [order]);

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
  const uploadEligibility = getEvidenceUploadEligibility(order, wallet ?? "");
  const myUploadedCount = wallet
    ? order.evidence.filter((ev) => ev.actor === wallet).length
    : 0;

  const updateQueueItem = (
    localId: string,
    patch: Partial<UploadQueueItem>
  ) => {
    setUploadQueue((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, ...patch } : item
      )
    );
  };

  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0 || !uploadEligibility.allowed) return;

    const initialItems: UploadQueueItem[] = files.map((file, idx) => ({
      localId: `${Date.now()}-${idx}-${file.name}`,
      name: file.name,
      size: file.size,
      status: "queued",
      progress: 0,
    }));

    setUploadQueue(initialItems);
    setUploading(true);

    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      const item = initialItems[i];
      const mimeType = resolveMimeType(file);

      if (
        !(ACCEPTED_EVIDENCE_MIME_TYPES as readonly string[]).includes(mimeType)
      ) {
        failCount += 1;
        updateQueueItem(item.localId, {
          status: "error",
          progress: 0,
          error:
            "Định dạng không hỗ trợ. Chỉ chấp nhận ảnh PNG, JPEG, PDF hoặc video WebM.",
        });
        continue;
      }

      if (file.size <= 0) {
        failCount += 1;
        updateQueueItem(item.localId, {
          status: "error",
          progress: 0,
          error: "Tệp rỗng (0 B), không thể tải lên.",
        });
        continue;
      }

      if (file.size > MAX_EVIDENCE_BYTES) {
        failCount += 1;
        updateQueueItem(item.localId, {
          status: "error",
          progress: 0,
          error: `Kích thước ${formatBytesVi(file.size)} vượt quá giới hạn 5 MiB.`,
        });
        continue;
      }

      try {
        updateQueueItem(item.localId, { status: "reading", progress: 30 });
        const base64 = await fileToBase64(file);
        updateQueueItem(item.localId, { status: "uploading", progress: 70 });
        const res = await escrowService.uploadEvidence(order.id, {
          name: file.name.slice(0, 120),
          type: mimeType,
          base64,
        });
        successCount += 1;
        updateQueueItem(item.localId, {
          status: "done",
          progress: 100,
          hash: res.hash,
        });
      } catch (err) {
        failCount += 1;
        updateQueueItem(item.localId, {
          status: "error",
          progress: 0,
          error: getErrorMessage(
            err,
            "Không thể tải tệp chứng cứ lên máy chủ."
          ),
        });
      }
    }

    if (successCount > 0) {
      await refresh();
      pushToast({
        tone: "emerald",
        title: `Đã tải lên ${successCount} tệp bằng chứng`,
        description:
          failCount > 0
            ? `${failCount} tệp gặp lỗi, vui lòng kiểm tra danh sách chi tiết.`
            : "Các tệp đã được lưu kèm mã băm SHA-256.",
      });
    } else if (failCount > 0) {
      pushToast({
        tone: "destructive",
        title: "Không thể tải tệp lên",
        description: "Vui lòng kiểm tra định dạng và dung lượng tệp (≤ 5 MiB).",
      });
    }

    setUploading(false);
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      void processFiles(files);
    }
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    if (!uploadEligibility.allowed || uploading) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void processFiles(e.dataTransfer.files);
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
              Nộp bằng chứng SHA-256
            </CardTitle>
            <CardDescription>
              Chấp nhận PNG, JPEG, PDF, WebM • Tối đa 5 MiB/tệp • Đã nộp{" "}
              <span className="font-mono-tabular font-semibold text-vpay-ink">
                {myUploadedCount}/{MAX_FILES_PER_PARTY}
              </span>{" "}
              tệp.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!uploadEligibility.allowed ? (
              <Alert variant="warning">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Không thể tải thêm bằng chứng</AlertTitle>
                <AlertDescription className="text-xs">
                  {uploadEligibility.reason}
                </AlertDescription>
              </Alert>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!uploading) setDragOver(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                }}
                onDrop={handleDrop}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,application/pdf,video/webm"
                  onChange={handleFileSelected}
                  className="hidden"
                  aria-label="Chọn nhiều tệp bằng chứng để tải lên"
                />

                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className={cn(
                    "flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                    dragOver
                      ? "border-primary bg-vpay-emerald/10"
                      : "border-border bg-surface-low/50 hover:border-primary hover:bg-surface-lowest"
                  )}
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-vpay-emerald/10 text-vpay-emerald">
                    {uploading ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <UploadCloud className="h-5 w-5" />
                    )}
                  </div>
                  <div className="text-sm font-semibold text-vpay-ink">
                    {uploading
                      ? "Đang tải tệp & tính SHA-256..."
                      : dragOver
                        ? "Thả tệp vào đây để tải lên"
                        : "Kéo thả hoặc chọn nhiều tệp"}
                  </div>
                  <div className="text-xs text-vpay-muted">
                    PNG, JPG, PDF, WebM (tối đa 5 MiB/tệp)
                  </div>
                </button>
              </div>
            )}

            {/* Multi-file upload queue with size & progress */}
            {uploadQueue.length > 0 && (
              <div className="space-y-2" aria-live="polite">
                <div className="flex items-center justify-between text-xs font-semibold text-vpay-ink">
                  <span>Tiến độ tải lên ({uploadQueue.length} tệp)</span>
                  {!uploading && (
                    <button
                      type="button"
                      onClick={() => setUploadQueue([])}
                      className="min-h-9 rounded px-2 text-[11px] font-medium text-vpay-muted hover:text-vpay-ink"
                    >
                      Đóng danh sách
                    </button>
                  )}
                </div>
                {uploadQueue.map((item) => (
                  <div
                    key={item.localId}
                    className={cn(
                      "space-y-1.5 rounded-lg border p-2.5 text-xs",
                      item.status === "error"
                        ? "border-vpay-danger/35 bg-vpay-danger-soft/30"
                        : item.status === "done"
                          ? "border-vpay-emerald/35 bg-vpay-emerald/5"
                          : "border-border bg-surface-lowest"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate font-medium text-vpay-ink">
                        {item.name}
                      </span>
                      <span className="shrink-0 font-mono-tabular text-[11px] text-vpay-muted">
                        {formatBytesVi(item.size)}
                      </span>
                    </div>

                    {(item.status === "reading" ||
                      item.status === "uploading" ||
                      item.status === "queued") && (
                      <div className="space-y-1">
                        <Progress value={item.progress} className="h-1.5" />
                        <div className="text-[11px] text-vpay-muted">
                          {item.status === "queued"
                            ? "Đang chờ..."
                            : item.status === "reading"
                              ? "Đang đọc tệp..."
                              : "Đang gửi lên máy chủ..."}
                        </div>
                      </div>
                    )}

                    {item.status === "done" && (
                      <div className="flex items-start gap-1.5 text-[11px] text-vpay-emerald-deep">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
                        <span className="min-w-0 break-all">
                          Đã lưu • SHA-256:{" "}
                          <code className="font-mono-tabular">
                            {item.hash ? truncateMiddle(item.hash, 10, 8) : "OK"}
                          </code>
                        </span>
                      </div>
                    )}

                    {item.status === "error" && (
                      <div className="flex items-start gap-1.5 text-[11px] text-vpay-danger">
                        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{item.error}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-lg border border-border bg-surface-low p-3 text-xs text-vpay-muted">
              <div className="flex items-center gap-1.5 font-semibold text-vpay-ink">
                <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                Xác thực toàn vẹn SHA-256
              </div>
              <p className="mt-1 leading-relaxed">
                Hệ thống kiểm tra định dạng thực tế của tệp, lưu mã băm SHA-256
                và cho phép bạn đối chiếu lại trực tiếp trên trình duyệt khi xem trước.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Evidence Gallery / Table */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <CardTitle className="text-base">
                Kho bằng chứng đã nộp ({order.evidence.length})
              </CardTitle>
              <CardDescription>
                Nhấn Xem để mở trình xem trực tiếp &amp; kiểm tra SHA-256 hoặc tải bản gốc.
              </CardDescription>
            </div>

            <SegmentedTabs
              value={senderFilter}
              onValueChange={setSenderFilter}
              ariaLabel="Lọc bằng chứng theo bên nộp"
              size="sm"
              items={[
                { value: "ALL", label: "Tất cả", count: counts.all },
                { value: "BUYER", label: "Người mua", count: counts.buyer },
                { value: "SELLER", label: "Người bán", count: counts.seller },
              ]}
            />
          </CardHeader>

          <CardContent className="space-y-3">
            {filteredEvidence.length === 0 ? (
              <StateDisplay
                variant="empty"
                compact
                title="Chưa có bằng chứng trong mục này"
                description="Hãy chọn hoặc kéo thả tệp PNG, JPEG, PDF hoặc WebM (≤ 5 MiB) để bổ sung bằng chứng vào hồ sơ."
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

                      <div className="flex flex-wrap items-center gap-2 text-xs text-vpay-muted">
                        <code className="truncate font-mono-tabular">
                          SHA-256: {truncateMiddle(ev.hash, 14, 12)}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyHash(ev.id, ev.hash)}
                          aria-label={`Sao chép mã SHA-256 của tệp ${ev.name}`}
                          className="inline-flex min-h-9 items-center gap-1 rounded px-2 py-1 text-[11px] font-medium hover:bg-surface-low hover:text-vpay-ink"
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
                        className="min-h-9"
                        onClick={() => {
                          setPreviewId(ev.id);
                          setPreviewOpen(true);
                        }}
                      >
                        <Eye className="h-4 w-4" />
                        Xem
                      </Button>
                      <Button type="button" variant="secondary" size="sm" className="min-h-9" asChild>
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
