"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  EyeOff,
  FileImage,
  Loader2,
  Scale,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ACCEPTED_EVIDENCE_MIME_TYPES,
  MAX_EVIDENCE_BYTES,
  fileToBase64,
} from "@/components/features/returns/dispute-flow-helpers";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS, phaseLabel } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import type { LiveDealSummary, LiveOrder } from "@/types/vpay";
import {
  JURY_CATEGORIES,
  getJuryErrorMessage,
  previewRedactPii,
} from "@/components/features/jury/jury-helpers";

interface EscalateToJuryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presetDealId?: string;
  onCreated?: (caseId: string) => void;
}

const ELIGIBLE_PHASES = new Set([
  "Disputed",
  "ReturnDisputed",
  "Funded",
  "Shipped",
  "Inspecting",
]);

export function EscalateToJuryModal({
  open,
  onOpenChange,
  presetDealId,
  onCreated,
}: EscalateToJuryModalProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [deals, setDeals] = useState<LiveDealSummary[]>([]);
  const [loadingDeals, setLoadingDeals] = useState(false);
  const [selectedDealId, setSelectedDealId] = useState(presetDealId ?? "");
  const [dealDetail, setDealDetail] = useState<LiveOrder | null>(null);
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState<string[]>([]);

  const [category, setCategory] = useState<string>(JURY_CATEGORIES[0]);
  const [reason, setReason] = useState("");
  const [summary, setSummary] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    setReason("");
    setSummary("");
    setCategory(JURY_CATEGORIES[0]);
    setSelectedDealId(presetDealId ?? "");
    setSelectedEvidenceIds([]);
    setSubmitError(null);
    setUploadError(null);
  }, [presetDealId]);

  useEffect(() => {
    if (!open) {
      setReason("");
      setSummary("");
      setCategory(JURY_CATEGORIES[0]);
      setSelectedDealId(presetDealId ?? "");
      setDealDetail(null);
      setSelectedEvidenceIds([]);
      setSubmitError(null);
      setUploadError(null);
      return;
    }
    let cancelled = false;
    setSubmitError(null);
    setUploadError(null);
    if (presetDealId) {
      setSelectedDealId(presetDealId);
      return;
    }
    setLoadingDeals(true);
    escrowService
      .listDeals()
      .then((rows) => {
        if (cancelled) return;
        const eligible = rows.filter((d) => ELIGIBLE_PHASES.has(d.phase));
        setDeals(eligible);
        if (eligible.length > 0) {
          setSelectedDealId((prev) => prev || eligible[0].id);
        } else {
          setSelectedDealId("");
        }
      })
      .catch(() => {
        if (cancelled) return;
        setDeals([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingDeals(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, presetDealId]);

  useEffect(() => {
    if (!open || !selectedDealId) {
      setDealDetail(null);
      return;
    }
    escrowService
      .getDeal(selectedDealId)
      .then((order) => {
        setDealDetail(order);
        setSelectedEvidenceIds(order.evidence.map((e) => e.id));
      })
      .catch(() => setDealDetail(null));
  }, [open, selectedDealId]);

  const piiPreview = useMemo(
    () => previewRedactPii(`${reason ? `${reason}\n` : ""}${summary}`),
    [reason, summary]
  );

  const handleUploadEvidence = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !selectedDealId) return;

    setUploadError(null);
    if (
      !(ACCEPTED_EVIDENCE_MIME_TYPES as readonly string[]).includes(file.type)
    ) {
      setUploadError("Chỉ hỗ trợ tệp PNG, JPEG, PDF hoặc WebM.");
      return;
    }
    if (file.size > MAX_EVIDENCE_BYTES) {
      setUploadError("Tệp vượt quá giới hạn 5 MiB.");
      return;
    }

    setUploading(true);
    try {
      const base64 = await fileToBase64(file);
      const uploaded = await escrowService.uploadEvidence(selectedDealId, {
        name: file.name.slice(0, 120),
        type: file.type,
        base64,
      });
      const updatedOrder = await escrowService.getDeal(selectedDealId);
      setDealDetail(updatedOrder);
      setSelectedEvidenceIds((prev) =>
        prev.includes(uploaded.id) ? prev : [...prev, uploaded.id]
      );
    } catch (err) {
      setUploadError(
        getJuryErrorMessage(err, "Không thể tải chứng cứ lên hồ sơ giao dịch.")
      );
    } finally {
      setUploading(false);
    }
  };

  const toggleEvidenceId = (id: string) => {
    setSelectedEvidenceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!selectedDealId) {
      setSubmitError("Vui lòng chọn giao dịch cần đưa ra Hội đồng Trọng tài.");
      return;
    }
    if (reason.trim().length < 5) {
      setSubmitError("Vui lòng nhập tiêu đề / lý do khiếu nại (tối thiểu 5 ký tự).");
      return;
    }
    if (summary.trim().length < 15) {
      setSubmitError(
        "Vui lòng mô tả chi tiết diễn biến tranh chấp (tối thiểu 15 ký tự) để cộng đồng trọng tài xem xét."
      );
      return;
    }

    setSubmitting(true);
    try {
      const created = await escrowService.jury.createCase({
        dealId: selectedDealId,
        reason: reason.trim(),
        summary: summary.trim(),
        category,
        evidenceIds: selectedEvidenceIds,
        requestId: crypto.randomUUID(),
      });
      onOpenChange(false);
      if (onCreated) {
        onCreated(created.caseId);
      } else {
        router.push(VPAY_ROUTES.APP_DISPUTE_DETAIL(selectedDealId));
      }
    } catch (err) {
      setSubmitError(
        getJuryErrorMessage(
          err,
          "Không thể gửi hồ sơ lên Hội đồng Cộng đồng. Hãy kiểm tra lại trạng thái giao dịch."
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && (submitting || uploading)) return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <Badge variant="emerald">
              <Scale className="h-3.5 w-3.5" />
              Hội đồng Trọng tài Cộng đồng (Không giới hạn)
            </Badge>
            <Badge variant="secondary">
              <EyeOff className="h-3.5 w-3.5" />
              Tự động che PII • Vote 3 ngày
            </Badge>
          </div>
          <DialogTitle className="mt-2">
            Gửi {TERMS.DISPUTE.toLowerCase()} lên {TERMS.JURY}
          </DialogTitle>
          <DialogDescription>
            Khiếu nại sẽ được mở công khai (đã ẩn danh thông tin cá nhân) để mọi
            thành viên cộng đồng — trừ người bán và người mua — xem và ký hợp
            đồng bỏ phiếu trong <strong>3 ngày</strong> (không cược tiền, ẩn số
            lượng phiếu trong suốt thời gian vote).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {!presetDealId && (
            <div className="space-y-1.5">
              <Label htmlFor="escalate-deal-select">Chọn {TERMS.DEAL.toLowerCase()} ký quỹ</Label>
              {loadingDeals ? (
                <div className="flex items-center gap-2 rounded-lg border border-border p-3 text-xs text-vpay-muted">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang tải danh sách giao dịch hợp lệ...
                </div>
              ) : deals.length === 0 ? (
                <Alert variant="warning">
                  <AlertDescription className="text-xs">
                    Chưa có giao dịch nào đang ở trạng thái tranh chấp hoặc ký quỹ
                    hợp lệ để chuyển {TERMS.JURY}.
                  </AlertDescription>
                </Alert>
              ) : (
                <Select value={selectedDealId} onValueChange={setSelectedDealId}>
                  <SelectTrigger id="escalate-deal-select">
                    <SelectValue placeholder="Chọn giao dịch cần phân xử" />
                  </SelectTrigger>
                  <SelectContent>
                    {deals.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.terms.title} ({phaseLabel(d.phase)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="escalate-category-select">Nhóm vấn đề tranh chấp</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger id="escalate-category-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {JURY_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="jury-reason-input">Tiêu đề ngắn (hiển thị trên bảng tin)</Label>
              <Input
                id="jury-reason-input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ví dụ: Giao thiếu phụ kiện và trầy xước vỏ máy"
                maxLength={140}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="jury-summary-input">
              Nội dung khiếu nại & yêu cầu xử lý
            </Label>
            <Textarea
              id="jury-summary-input"
              rows={4}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Mô tả rõ tình trạng hàng hóa, thỏa thuận ban đầu và yêu cầu của bạn..."
              maxLength={2500}
            />
          </div>

          {/* Automatic PII Redaction Preview */}
          {(reason.trim() || summary.trim()) && (
            <div className="rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/5 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-vpay-emerald-deep">
                  <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                  Xem trước bản ẩn danh (hiển thị cho Hội đồng & Cộng đồng)
                </span>
                {piiPreview.maskedCount > 0 ? (
                  <Badge variant="emerald">
                    Đã tự động che {piiPreview.maskedCount} thông tin nhạy cảm
                  </Badge>
                ) : (
                  <Badge variant="secondary">Không phát hiện SĐT/Email/Địa chỉ</Badge>
                )}
              </div>
              <p className="mt-2 whitespace-pre-wrap rounded-lg border border-vpay-emerald/20 bg-surface-lowest p-2.5 text-vpay-ink">
                {piiPreview.redacted}
              </p>
              {piiPreview.categories.length > 0 && (
                <p className="mt-1.5 text-[11px] text-vpay-muted">
                  Đã ẩn tự động: {piiPreview.categories.join(", ")}. Tên thật và
                  tài khoản ví của hai bên luôn được thay bằng bí danh ẩn danh.
                </p>
              )}
            </div>
          )}

          {/* Evidence Selection & Upload with PII Blur Notice */}
          <div className="space-y-2 rounded-xl border border-border bg-surface-low/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-vpay-ink">
                  Chứng cứ đính kèm ({selectedEvidenceIds.length})
                </div>
                <p className="text-xs text-vpay-muted">
                  Ảnh/video được gắn lớp làm mờ vùng nhạy cảm (khuôn mặt, SĐT, địa
                  chỉ) và đóng dấu bảo mật khi trình trọng tài cộng đồng.
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,application/pdf,video/webm"
                className="hidden"
                onChange={(e) => void handleUploadEvidence(e)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9"
                disabled={!selectedDealId || uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UploadCloud className="h-3.5 w-3.5" />
                )}
                Tải thêm ảnh / video
              </Button>
            </div>

            {uploadError && (
              <Alert variant="destructive" className="py-2">
                <AlertDescription className="text-xs">{uploadError}</AlertDescription>
              </Alert>
            )}

            {dealDetail && dealDetail.evidence.length > 0 ? (
              <div className="space-y-1.5 pt-1">
                {dealDetail.evidence.map((ev) => {
                  const checked = selectedEvidenceIds.includes(ev.id);
                  return (
                    <label
                      key={ev.id}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-surface-lowest px-3 py-2 text-xs hover:bg-surface-low"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => toggleEvidenceId(ev.id)}
                        />
                        <FileImage className="h-4 w-4 shrink-0 text-vpay-emerald" />
                        <span className="truncate font-medium text-vpay-ink">
                          {ev.name}
                        </span>
                      </span>
                      <Badge variant="secondary" className="shrink-0 text-[10px]">
                        Tự động che mờ PII
                      </Badge>
                    </label>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-vpay-muted">
                Chưa có tệp chứng cứ nào trên giao dịch này. Bạn có thể tải ảnh/video
                lên ngay ở nút bên trên.
              </p>
            )}
          </div>

          {submitError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Không thể gửi hồ sơ</AlertTitle>
              <AlertDescription className="text-xs">{submitError}</AlertDescription>
            </Alert>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              Đóng
            </Button>
            <Button
              type="submit"
              variant="accent"
              disabled={submitting || !selectedDealId}
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Gửi lên Hội đồng bỏ phiếu (3 ngày)
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
