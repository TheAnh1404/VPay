"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  WalletCards,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { TechDetails } from "@/components/shared/TechDetails";
import { errorMessage, isFreshAuthError } from "@/lib/errors";
import { formatDurationVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import type { AdminPolicyUpdateInput, LivePolicy } from "@/types/vpay";

const POLICY_FIELDS: Array<{
  key: keyof AdminPolicyUpdateInput;
  label: string;
  helper: string;
  min: number;
}> = [
  {
    key: "reserve",
    label: "Thời hạn giữ chỗ (reserve)",
    helper: "Tối thiểu 60 giây. Thời gian người mua khóa chỗ trước khi ký nạp ký quỹ.",
    min: 60,
  },
  {
    key: "invite",
    label: "Hiệu lực lời mời (invite)",
    helper: "Thời gian liên kết mời có hiệu lực kể từ lúc tạo hoặc xoay vòng.",
    min: 1,
  },
  {
    key: "ship_window",
    label: "Hạn gửi hàng mặc định (ship_window)",
    helper: "Thời hạn người bán bàn giao hàng sau khi ký quỹ.",
    min: 1,
  },
  {
    key: "inspection",
    label: "Hạn hậu kiểm mặc định (inspection)",
    helper: "Thời hạn người mua kiểm tra hàng (hoặc người bán kiểm tra hàng hoàn).",
    min: 1,
  },
  {
    key: "return_window",
    label: "Hạn gửi trả hàng (return_window)",
    helper: "Thời hạn người mua gửi hàng hoàn sau khi có yêu cầu hoàn hàng.",
    min: 1,
  },
  {
    key: "review",
    label: "Hạn rà soát khiếu nại (review)",
    helper: "Ngưỡng thời gian cảnh báo SLA rà soát hồ sơ.",
    min: 1,
  },
];

function policyToFormValues(p: LivePolicy): Record<string, string> {
  return {
    reserve: String(p.reserve),
    invite: String(p.invite),
    ship_window: String(p.ship_window),
    inspection: String(p.inspection),
    return_window: String(p.return_window),
    review: String(p.review),
  };
}

export function AdminPolicyView() {
  const session = useAccount();
  const { pushToast } = useToast();
  const [policy, setPolicy] = useState<LivePolicy | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingPayload, setPendingPayload] =
    useState<AdminPolicyUpdateInput | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [publishedVersion, setPublishedVersion] = useState<number | null>(null);

  const loadPolicy = useCallback(async (silent = false) => {
    if (silent) {
      setRefreshing(true);
    }
    try {
      const p = await escrowService.getPolicy();
      setPolicy(p);
      setFormValues(policyToFormValues(p));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Không thể tải chính sách hiện hành."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  const diffs = useMemo(() => {
    if (!policy) return [];
    return POLICY_FIELDS.map((field) => {
      const before = policy[field.key];
      const raw = formValues[field.key] ?? "";
      const after = raw.trim() === "" ? NaN : Number(raw);
      return {
        key: field.key,
        label: field.label,
        before,
        after,
        changed: Number.isInteger(after) ? after !== before : raw.trim() !== String(before),
      };
    });
  }, [policy, formValues]);

  const changedDiffs = useMemo(() => diffs.filter((d) => d.changed), [diffs]);
  const isDirty = changedDiffs.length > 0;

  const handleReset = () => {
    if (!policy) return;
    setFormValues(policyToFormValues(policy));
    setPublishError(null);
    setPublishedVersion(null);
  };

  const handleValidateAndConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!policy || !isDirty) return;

    setPublishError(null);
    setPublishedVersion(null);
    setNeedsReauth(false);

    const payload: AdminPolicyUpdateInput = {};
    for (const f of POLICY_FIELDS) {
      const raw = (formValues[f.key] ?? "").trim();
      const num = Number(raw);
      if (!raw || !Number.isInteger(num) || num < f.min || num > 2592000) {
        setPublishError(
          `${f.label} phải là số nguyên từ ${f.min.toLocaleString("vi-VN")} đến 2.592.000 giây.`
        );
        return;
      }
      payload[f.key] = num;
    }

    setPendingPayload(payload);
    setConfirmOpen(true);
  };

  const handleConfirmPublish = async () => {
    if (!pendingPayload) return;
    setPublishing(true);
    setPublishError(null);
    setNeedsReauth(false);
    try {
      const next = await escrowService.admin.publishPolicy(pendingPayload);
      setPolicy(next);
      setFormValues(policyToFormValues(next));
      setPublishedVersion(next.version);
      setConfirmOpen(false);
      setPendingPayload(null);
      pushToast({
        tone: "emerald",
        title: `Đã ban hành chính sách v${next.version}`,
        description: `Đã cập nhật ${changedDiffs.length} thông số thời hạn mặc định.`,
      });
    } catch (err) {
      if (isFreshAuthError(err)) setNeedsReauth(true);
      setPublishError(
        errorMessage(err, "Không thể ban hành phiên bản chính sách mới.")
      );
      setConfirmOpen(false);
    } finally {
      setPublishing(false);
    }
  };

  if (loading) return <StateDisplay variant="loading" />;

  if (error || !policy) {
    return (
      <StateDisplay
        variant="error"
        description={error ?? undefined}
        onAction={() => void loadPolicy()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="accent">Phiên bản v{policy.version}</Badge>
              <Badge variant="emerald">
                {policy.network ?? "TESTNET"} • {policy.asset ?? "USDC"}
              </Badge>
              <Badge variant={policy.usdcActive ? "emerald" : "warning"}>
                {policy.usdcActive ? "Hợp đồng USDC hoạt động" : "Chưa kích hoạt hợp đồng USDC"}
              </Badge>
              {policy.activeContractId && (
                <Badge variant="outline" className="font-mono-tabular">
                  {truncateMiddle(policy.activeContractId, 6, 4)}
                </Badge>
              )}
            </div>
            <CardTitle className="mt-2 flex items-center gap-2 text-base">
              <SlidersHorizontal className="h-4 w-4 text-vpay-emerald" />
              Cấu hình thời hạn mặc định cho giao dịch mới
            </CardTitle>
            <CardDescription>
              Chính sách mới chỉ áp dụng cho các giao dịch tạo mới hoặc cập nhật
              điều khoản sau thời điểm ban hành. Yêu cầu phiên Admin ≤ 10 phút.
            </CardDescription>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={() => void loadPolicy(true)}
            className="min-h-9 self-start sm:self-auto"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Tải lại
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {!policy.usdcActive && (
            <Alert variant={policy.registryError ? "destructive" : "warning"}>
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>
                {policy.registryError
                  ? "Lỗi cấu hình hợp đồng ký quỹ"
                  : "Chưa kích hoạt hợp đồng ký quỹ USDC trên Testnet"}
              </AlertTitle>
              <AlertDescription className="mt-1 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {policy.registryError ??
                      "Hệ thống chưa cấu hình đầy đủ hợp đồng USDC và khóa điều phối trên máy chủ API để mở giao dịch mới."}
                  </span>
                  <Button asChild variant="outline" size="sm" className="min-h-9">
                    <Link href={VPAY_ROUTES.TESTNET}>Mở Trợ giúp Testnet</Link>
                  </Button>
                </div>
                <TechDetails summary="Chi tiết biến môi trường cấu hình">
                  <p className="font-mono-tabular">
                    Cần thiết lập <code className="font-semibold">SOROBAN_ESCROW_CONTRACT_ID_USDC</code> (hoặc{" "}
                    <code className="font-semibold">VPAY_ESCROW_CONTRACTS</code>),{" "}
                    <code className="font-semibold">VPAY_ADMIN_ADDRESS</code> và{" "}
                    <code className="font-semibold">VPAY_COORDINATOR_SECRET</code> trên máy chủ API.
                  </p>
                </TechDetails>
              </AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleValidateAndConfirm} className="space-y-5">
            <div className="grid gap-4 md:grid-cols-2">
              {POLICY_FIELDS.map((field) => {
                const numericVal = Number(formValues[field.key] || 0);
                const origVal = policy[field.key];
                const changed =
                  Number.isInteger(numericVal) &&
                  (formValues[field.key] ?? "").trim() !== "" &&
                  numericVal !== origVal;

                return (
                  <div
                    key={field.key}
                    className={`space-y-2 rounded-xl border p-4 transition-colors ${
                      changed
                        ? "border-vpay-emerald/60 bg-vpay-emerald/5"
                        : "border-border bg-surface-low/40"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label htmlFor={`pol-${field.key}`}>
                        {field.label} (giây)
                      </Label>
                      <div className="flex items-center gap-1.5">
                        {changed && (
                          <Badge variant="emerald" className="text-[11px]">
                            Đã sửa
                          </Badge>
                        )}
                        <Badge variant="outline" className="font-mono-tabular">
                          ≈ {formatDurationVi(numericVal)}
                        </Badge>
                      </div>
                    </div>
                    <Input
                      id={`pol-${field.key}`}
                      type="number"
                      min={field.min}
                      max={2592000}
                      value={formValues[field.key] ?? ""}
                      onChange={(e) => {
                        setPublishedVersion(null);
                        setFormValues((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }));
                      }}
                      className="font-mono-tabular"
                      required
                    />
                    <p className="text-xs text-vpay-muted">
                      {field.helper} Hiện tại:{" "}
                      <span className="font-mono-tabular font-semibold text-vpay-ink">
                        {origVal.toLocaleString("vi-VN")}s ({formatDurationVi(origVal)})
                      </span>
                    </p>
                  </div>
                );
              })}
            </div>

            {publishError && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Ban hành thất bại</AlertTitle>
                <AlertDescription className="space-y-2">
                  <p>{publishError}</p>
                  {needsReauth && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-9"
                      onClick={() =>
                        void session
                          .connect()
                          .then(() => {
                            setNeedsReauth(false);
                            setPublishError(null);
                          })
                          .catch((err: unknown) =>
                            setPublishError(
                              errorMessage(err, "Không thể xác thực lại ví Admin.")
                            )
                          )
                      }
                    >
                      <WalletCards className="h-4 w-4" />
                      Xác thực lại ví Admin
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}

            {publishedVersion !== null && (
              <Alert variant="emerald">
                <CheckCircle2 className="h-4 w-4" />
                <AlertTitle>
                  Đã ban hành chính sách phiên bản v{publishedVersion}
                </AlertTitle>
              </Alert>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="text-xs text-vpay-muted">
                {isDirty ? (
                  <span>
                    Có{" "}
                    <strong className="font-semibold text-vpay-ink">
                      {changedDiffs.length}
                    </strong>{" "}
                    thông số thay đổi so với phiên bản v{policy.version}.
                  </span>
                ) : (
                  <span>Chưa có thay đổi nào so với phiên bản v{policy.version}.</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isDirty && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleReset}
                    disabled={publishing}
                    className="min-h-10"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Khôi phục
                  </Button>
                )}
                <Button
                  type="submit"
                  variant="accent"
                  disabled={!isDirty || publishing}
                  className="min-h-10"
                >
                  {publishing ? "Đang ban hành..." : "Xem thay đổi & Ban hành"}
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Xác nhận ban hành chính sách v${policy.version + 1}`}
        description="Các thông số thay đổi dưới đây sẽ áp dụng cho tất cả giao dịch ký quỹ tạo mới sau khi ban hành."
        tone="default"
        confirmLabel="Xác nhận ban hành"
        busy={publishing}
        acknowledgeLabel="Tôi đã kiểm tra bảng đối chiếu và xác nhận ban hành chính sách mới toàn hệ thống."
        onConfirm={handleConfirmPublish}
      >
        <div className="space-y-3">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-left text-vpay-muted">
                  <th className="py-1.5 pr-3 font-semibold">Thông số</th>
                  <th className="py-1.5 pr-3 font-semibold">
                    Trước (v{policy.version})
                  </th>
                  <th className="py-1.5 font-semibold">Sau</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {changedDiffs.map((d) => (
                  <tr key={d.key}>
                    <td className="py-2 pr-3 font-medium text-vpay-ink">
                      {d.label}
                    </td>
                    <td className="py-2 pr-3 font-mono-tabular text-vpay-muted">
                      {d.before.toLocaleString("vi-VN")}s ({formatDurationVi(d.before)})
                    </td>
                    <td className="py-2 font-mono-tabular font-semibold text-vpay-emerald-deep">
                      → {Number.isFinite(d.after) ? `${d.after.toLocaleString("vi-VN")}s (${formatDurationVi(d.after)})` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {diffs.length - changedDiffs.length > 0 && (
            <p className="text-[11px] text-vpay-muted">
              {diffs.length - changedDiffs.length} thông số khác giữ nguyên giá trị hiện tại.
            </p>
          )}
        </div>
      </ConfirmActionDialog>
    </div>
  );
}
