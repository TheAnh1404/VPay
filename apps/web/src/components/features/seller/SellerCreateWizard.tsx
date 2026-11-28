"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOptionalAccount } from "@/components/live/session";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StepWizard, type WizardStep } from "@/components/shared/StepWizard";
import { XlmAmount } from "@/components/shared/XlmAmount";
import { saveInviteToken } from "@/components/features/transactions/transaction-helpers";
import { formatDurationVi, parseXlmToStroops } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import type { LivePolicy } from "@/types/vpay";

const WIZARD_STEPS: WizardStep[] = [
  { id: 1, title: "Hàng hóa & Giá XLM", description: "Tên, số lượng, giá trị" },
  {
    id: 2,
    title: "Cam kết & Thời hạn",
    description: "Hậu kiểm, gửi hàng, hoàn trả",
  },
  {
    id: 3,
    title: "Xem lại & Khởi tạo",
    description: "Tạo hợp đồng & liên kết mời",
  },
];

export function SellerCreateWizard() {
  const router = useRouter();
  const session = useOptionalAccount();
  const user = session?.user;

  const [policy, setPolicy] = useState<LivePolicy | null>(null);
  const [policyLoading, setPolicyLoading] = useState(true);
  const [policyError, setPolicyError] = useState("");

  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  // Step 1 fields
  const [title, setTitle] = useState("");
  const [amountXlm, setAmountXlm] = useState("100");
  const [quantity, setQuantity] = useState(1);
  const [condition, setCondition] = useState("Nguyên bản, đầy đủ phụ kiện");
  const [description, setDescription] = useState("");

  // Step 2 fields
  const [commitments, setCommitments] = useState("");
  const [returnTerms, setReturnTerms] = useState(
    "Chấp nhận hoàn trả nếu sản phẩm không đúng mô tả hoặc lỗi kỹ thuật khi đồng kiểm."
  );
  const [inspectionSec, setInspectionSec] = useState<number>(259200);
  const [shipWindowSec, setShipWindowSec] = useState<number>(172800);

  // Idempotent requestId cache for exact payload
  const idempotencyRef = useRef<{ body: string; id: string } | null>(null);

  const loadPolicy = async () => {
    setPolicyLoading(true);
    setPolicyError("");
    try {
      const p = await escrowService.getPolicy();
      setPolicy(p);
      if (p.inspection > 0) setInspectionSec(p.inspection);
      if (p.ship_window > 0) setShipWindowSec(p.ship_window);
    } catch (err) {
      setPolicyError(
        err instanceof Error ? err.message : "Không tải được chính sách hệ thống."
      );
    } finally {
      setPolicyLoading(false);
    }
  };

  useEffect(() => {
    void loadPolicy();
  }, []);

  const parsedStroops = useMemo(() => {
    try {
      const s = parseXlmToStroops(amountXlm);
      return BigInt(s) > 0n ? s : null;
    } catch {
      return null;
    }
  }, [amountXlm]);

  const handleNext = () => {
    setErrorMsg("");
    if (step === 0) {
      if (!title.trim()) {
        setErrorMsg("Vui lòng nhập tên hàng hóa giao dịch.");
        return;
      }
      if (!parsedStroops) {
        setErrorMsg("Giá trị XLM phải lớn hơn 0 (tối đa 7 chữ số thập phân).");
        return;
      }
      if (!Number.isInteger(quantity) || quantity < 1) {
        setErrorMsg("Số lượng phải là số nguyên lớn hơn hoặc bằng 1.");
        return;
      }
      if (!condition.trim() || !description.trim()) {
        setErrorMsg("Vui lòng nhập tình trạng và mô tả chi tiết sản phẩm.");
        return;
      }
    }
    if (step === 1) {
      if (!commitments.trim() || !returnTerms.trim()) {
        setErrorMsg("Vui lòng nhập cam kết người bán và điều kiện trả hàng.");
        return;
      }
      if (inspectionSec < 1 || shipWindowSec < 1) {
        setErrorMsg("Thời hạn hậu kiểm và gửi hàng phải lớn hơn 0 giây.");
        return;
      }
    }
    setStep((s) => Math.min(WIZARD_STEPS.length - 1, s + 1));
  };

  const handleCreateDeal = async () => {
    setErrorMsg("");
    if (!parsedStroops) {
      setErrorMsg("Số tiền XLM không hợp lệ.");
      return;
    }
    if (user?.disabled) {
      setErrorMsg("Tài khoản của bạn đang bị hạn chế tạo giao dịch mới.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        quantity,
        condition: condition.trim(),
        commitments: commitments.trim(),
        returnTerms: returnTerms.trim(),
        amount: parsedStroops,
        inspection: inspectionSec,
        ship_window: shipWindowSec,
      };
      const serialized = JSON.stringify(payload);
      if (idempotencyRef.current?.body !== serialized) {
        idempotencyRef.current = {
          body: serialized,
          id: crypto.randomUUID(),
        };
      }

      const result = await escrowService.createDeal({
        ...payload,
        requestId: idempotencyRef.current.id,
      });

      if (user?.address && result.invitation) {
        saveInviteToken(user.address, result.id, result.invitation);
      }

      const inviteUrl = `${VPAY_ROUTES.APP_TX_INVITE(result.id)}?token=${encodeURIComponent(result.invitation)}`;
      router.push(inviteUrl);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Không thể khởi tạo giao dịch."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (policyLoading) {
    return <StateDisplay variant="loading" />;
  }

  if (policyError) {
    return (
      <StateDisplay
        variant="error"
        title="Không tải được cấu hình chính sách ký quỹ"
        description={policyError}
        onAction={() => void loadPolicy()}
      />
    );
  }

  if (user?.disabled) {
    return (
      <StateDisplay
        variant="forbidden"
        title="Tài khoản đang bị hạn chế"
        description="Ví hiện tại không được phép tạo giao dịch mới. Liên hệ quản trị viên nếu cần hỗ trợ."
        actionLabel="Về bảng điều khiển"
        actionHref={VPAY_ROUTES.APP_DASHBOARD}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-xs font-medium text-vpay-muted">
        <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
          Tổng quan
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <Link
          href={VPAY_ROUTES.APP_SELLER_ORDERS}
          className="hover:text-vpay-ink"
        >
          Đơn hàng Người bán
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="font-semibold text-vpay-ink">Tạo giao dịch mới</span>
      </div>

      {/* Stepper */}
      <Card>
        <CardContent className="p-4">
          <StepWizard
            steps={WIZARD_STEPS}
            currentStepIndex={step}
            onStepClick={(idx) => {
              setErrorMsg("");
              setStep(idx);
            }}
          />
        </CardContent>
      </Card>

      {errorMsg && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Kiểm tra lại thông tin</AlertTitle>
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {step === 0 && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-4">
                <CardTitle className="text-base">
                  1. Thông tin hàng hóa &amp; Giá ký quỹ (XLM)
                </CardTitle>
                <Badge variant="emerald">Stellar Testnet</Badge>
              </CardHeader>
              <CardContent className="space-y-5 pt-6">
                <div className="space-y-2">
                  <Label htmlFor="deal-title">
                    Tên hàng hóa / giao dịch{" "}
                    <span className="text-vpay-danger">*</span>
                  </Label>
                  <Input
                    id="deal-title"
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="VD: MacBook Pro M3 Pro 14-inch 18GB/512GB..."
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="deal-amount">
                      Tổng giá trị ký quỹ (XLM){" "}
                      <span className="text-vpay-danger">*</span>
                    </Label>
                    <Input
                      id="deal-amount"
                      value={amountXlm}
                      onChange={(e) => setAmountXlm(e.target.value)}
                      placeholder="100"
                      className="font-mono-tabular text-base font-bold"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {["25", "50", "100", "250", "500"].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setAmountXlm(preset)}
                          className="rounded bg-surface-low px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-vpay-muted hover:bg-surface-container hover:text-vpay-ink"
                        >
                          {preset} XLM
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="deal-qty">
                      Số lượng <span className="text-vpay-danger">*</span>
                    </Label>
                    <Input
                      id="deal-qty"
                      type="number"
                      min={1}
                      value={quantity}
                      onChange={(e) =>
                        setQuantity(Math.max(1, Number(e.target.value) || 1))
                      }
                      className="font-mono-tabular"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="deal-condition">
                    Tình trạng sản phẩm{" "}
                    <span className="text-vpay-danger">*</span>
                  </Label>
                  <Input
                    id="deal-condition"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                    placeholder="VD: Mới 100% nguyên seal / 99% nguyên zin..."
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="deal-desc">
                    Mô tả chi tiết sản phẩm{" "}
                    <span className="text-vpay-danger">*</span>
                  </Label>
                  <Textarea
                    id="deal-desc"
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Ghi rõ thông số kỹ thuật, số serial/IMEI, phụ kiện đi kèm..."
                  />
                </div>
              </CardContent>
            </Card>
          )}

          {step === 1 && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-4">
                <CardTitle className="text-base">
                  2. Cam kết chất lượng &amp; Khung thời gian
                </CardTitle>
                <Badge variant="info">
                  Policy v{policy?.version ?? 1}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-5 pt-6">
                <div className="space-y-2">
                  <Label htmlFor="deal-commitments">
                    Cam kết của người bán{" "}
                    <span className="text-vpay-danger">*</span>
                  </Label>
                  <Textarea
                    id="deal-commitments"
                    rows={3}
                    value={commitments}
                    onChange={(e) => setCommitments(e.target.value)}
                    placeholder="VD: Máy nguyên bản chưa qua sửa chữa, bao test lỗi 72h..."
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="deal-return">
                    Điều kiện &amp; quy định trả hàng{" "}
                    <span className="text-vpay-danger">*</span>
                  </Label>
                  <Textarea
                    id="deal-return"
                    rows={3}
                    value={returnTerms}
                    onChange={(e) => setReturnTerms(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="deal-inspection">
                      Thời gian hậu kiểm (giây)
                    </Label>
                    <Input
                      id="deal-inspection"
                      type="number"
                      min={1}
                      value={inspectionSec}
                      onChange={(e) =>
                        setInspectionSec(
                          Math.max(1, Number(e.target.value) || 1)
                        )
                      }
                      className="font-mono-tabular"
                    />
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-vpay-muted">
                      <span>Tương đương: {formatDurationVi(inspectionSec)}</span>
                      {[
                        { label: "24h", sec: 86400 },
                        { label: "72h", sec: 259200 },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setInspectionSec(p.sec)}
                          className="rounded bg-surface-low px-2 py-0.5 font-semibold hover:bg-surface-container"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="deal-ship">Hạn gửi hàng (giây)</Label>
                    <Input
                      id="deal-ship"
                      type="number"
                      min={1}
                      value={shipWindowSec}
                      onChange={(e) =>
                        setShipWindowSec(
                          Math.max(1, Number(e.target.value) || 1)
                        )
                      }
                      className="font-mono-tabular"
                    />
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-vpay-muted">
                      <span>Tương đương: {formatDurationVi(shipWindowSec)}</span>
                      {[
                        { label: "24h", sec: 86400 },
                        { label: "48h", sec: 172800 },
                        { label: "72h", sec: 259200 },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setShipWindowSec(p.sec)}
                          className="rounded bg-surface-low px-2 py-0.5 font-semibold hover:bg-surface-container"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {step === 2 && (
            <Card>
              <CardHeader className="border-b border-border pb-4">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="h-4 w-4 text-vpay-emerald" />
                  3. Xác nhận khởi tạo hợp đồng &amp; tạo liên kết mời
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6 text-sm">
                <div className="rounded-xl border border-border bg-surface-low p-4 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-xs text-vpay-muted">Sản phẩm</div>
                      <div className="text-base font-bold text-vpay-ink">
                        {title} (SL: {quantity})
                      </div>
                    </div>
                    {parsedStroops && (
                      <XlmAmount
                        amount={parsedStroops}
                        size="lg"
                        className="items-end"
                      />
                    )}
                  </div>
                  <div className="grid gap-2 text-xs sm:grid-cols-2">
                    <div>
                      <span className="text-vpay-muted">Tình trạng: </span>
                      <span className="font-medium text-vpay-ink">
                        {condition}
                      </span>
                    </div>
                    <div>
                      <span className="text-vpay-muted">Phí nền tảng: </span>
                      <span className="font-semibold text-vpay-emerald">
                        0 XLM
                      </span>
                    </div>
                    <div>
                      <span className="text-vpay-muted">Hậu kiểm: </span>
                      <span className="font-medium text-vpay-ink">
                        {formatDurationVi(inspectionSec)}
                      </span>
                    </div>
                    <div>
                      <span className="text-vpay-muted">Hạn gửi hàng: </span>
                      <span className="font-medium text-vpay-ink">
                        {formatDurationVi(shipWindowSec)}
                      </span>
                    </div>
                  </div>
                  <div className="border-t border-border pt-2 text-xs">
                    <div className="font-semibold text-vpay-ink">Cam kết:</div>
                    <p className="mt-0.5 text-vpay-muted">{commitments}</p>
                  </div>
                  <div className="text-xs">
                    <div className="font-semibold text-vpay-ink">
                      Điều kiện trả hàng:
                    </div>
                    <p className="mt-0.5 text-vpay-muted">{returnTerms}</p>
                  </div>
                </div>

                <Alert variant="info">
                  <ShieldCheck className="h-4 w-4" />
                  <AlertTitle>Cơ chế khóa điều khoản bất biến</AlertTitle>
                  <AlertDescription className="text-xs">
                    Sau khi tạo, hệ thống sinh mã mời duy nhất (`/join/...`) để
                    bạn gửi người mua xem điều khoản và nạp XLM vào hợp đồng
                    Soroban. Yêu cầu này sử dụng khóa idempotent để chống tạo
                    trùng.
                  </AlertDescription>
                </Alert>
              </CardContent>
            </Card>
          )}

          {/* Step Navigation Buttons */}
          <div className="flex items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={step === 0 || submitting}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
            >
              <ArrowLeft className="h-4 w-4" />
              Quay lại
            </Button>

            {step < WIZARD_STEPS.length - 1 ? (
              <Button type="button" variant="default" onClick={handleNext}>
                Tiếp tục
                <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="button"
                variant="accent"
                disabled={submitting}
                onClick={() => void handleCreateDeal()}
              >
                <CheckCircle2 className="h-4 w-4" />
                {submitting
                  ? "Đang khởi tạo giao dịch..."
                  : "Tạo giao dịch & Lấy liên kết mời"}
              </Button>
            )}
          </div>
        </div>

        {/* Right Summary Sidebar */}
        <Card className="lg:sticky lg:top-20 lg:col-span-4">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Lock className="h-4 w-4 text-vpay-emerald" />
              Tóm tắt hợp đồng XLM
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-4 text-xs">
            <div className="flex items-baseline justify-between">
              <span className="text-vpay-muted">Giá trị ký quỹ</span>
              {parsedStroops ? (
                <XlmAmount
                  amount={parsedStroops}
                  size="lg"
                  className="items-end"
                />
              ) : (
                <span className="font-mono-tabular font-semibold text-vpay-danger">
                  Chưa hợp lệ
                </span>
              )}
            </div>

            <div className="space-y-2 rounded-lg bg-surface-low p-3">
              <div className="flex justify-between">
                <span className="text-vpay-muted">Phí nền tảng VPay</span>
                <span className="font-mono-tabular font-semibold text-vpay-emerald">
                  0 XLM
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-vpay-muted">Mạng lưới</span>
                <span className="font-semibold text-vpay-ink">
                  Stellar Testnet
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-vpay-muted">Hạn hậu kiểm</span>
                <span className="font-semibold text-vpay-ink">
                  {formatDurationVi(inspectionSec)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-vpay-muted">Hạn gửi hàng</span>
                <span className="font-semibold text-vpay-ink">
                  {formatDurationVi(shipWindowSec)}
                </span>
              </div>
              {policy && (
                <div className="flex justify-between">
                  <span className="text-vpay-muted">Hạn hoàn trả (mặc định)</span>
                  <span className="font-semibold text-vpay-ink">
                    {formatDurationVi(policy.return_window)}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-start gap-2 text-vpay-muted">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
              <span>
                Chỉ đóng gói và bàn giao vận đơn sau khi trạng thái chuyển sang{" "}
                <strong className="text-vpay-ink">Đã ký quỹ (Funded)</strong>.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
