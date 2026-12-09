"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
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
import { StateDisplay } from "@/components/shared/StateDisplay";
import {
  getErrorMessage,
  isFreshAuthError,
} from "@/components/features/returns/dispute-flow-helpers";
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
    helper: "Tối thiểu 60 giây. Thời gian người mua khóa chỗ trước khi ký nạp USDC / XLM.",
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
    helper: "Thời hạn người mua gửi hàng hoàn sau phán quyết ReturnRequired.",
    min: 1,
  },
  {
    key: "review",
    label: "Hạn rà soát tranh chấp (review)",
    helper: "Ngưỡng thời gian cảnh báo SLA rà soát hồ sơ.",
    min: 1,
  },
];

export function AdminPolicyView() {
  const session = useAccount();
  const [policy, setPolicy] = useState<LivePolicy | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [publishedVersion, setPublishedVersion] = useState<number | null>(null);

  const loadPolicy = useCallback(async () => {
    try {
      const p = await escrowService.getPolicy();
      setPolicy(p);
      setFormValues({
        reserve: String(p.reserve),
        invite: String(p.invite),
        ship_window: String(p.ship_window),
        inspection: String(p.inspection),
        return_window: String(p.return_window),
        review: String(p.review),
      });
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, "Không thể tải chính sách hiện hành."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishError(null);
    setPublishedVersion(null);
    setNeedsReauth(false);

    const payload: AdminPolicyUpdateInput = {};
    for (const f of POLICY_FIELDS) {
      const num = Number(formValues[f.key]);
      if (!Number.isInteger(num) || num < f.min || num > 2592000) {
        setPublishError(
          `${f.label} phải là số nguyên từ ${f.min} đến 2.592.000 giây.`
        );
        return;
      }
      payload[f.key] = num;
    }

    setPublishing(true);
    try {
      const next = await escrowService.admin.publishPolicy(payload);
      setPolicy(next);
      setPublishedVersion(next.version);
    } catch (err) {
      if (isFreshAuthError(err)) setNeedsReauth(true);
      setPublishError(
        getErrorMessage(err, "Không thể ban hành phiên bản chính sách mới.")
      );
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
                {policy.network ?? "TESTNET"} • {policy.asset ?? "XLM"}
              </Badge>
              <Badge variant={policy.usdcActive ? "emerald" : "warning"}>
                {policy.usdcActive ? "USDC Contract Active" : "Chưa kích hoạt USDC Contract"}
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
            onClick={() => void loadPolicy()}
          >
            <RefreshCw className="h-4 w-4" />
            Tải lại
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {!policy.usdcActive && (
            <Alert variant={policy.registryError ? "destructive" : "warning"}>
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>
                {policy.registryError
                  ? "Lỗi cấu hình registry hợp đồng Soroban"
                  : "Chưa kích hoạt hợp đồng ký quỹ Circle USDC trên Testnet"}
              </AlertTitle>
              <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  {policy.registryError ??
                    "Cần cấu hình SOROBAN_ESCROW_CONTRACT_ID_USDC (hoặc VPAY_ESCROW_CONTRACTS), VPAY_ADMIN_ADDRESS và VPAY_COORDINATOR_SECRET trong apps/api/.env.local để mở giao dịch mới."}
                </span>
                <Button asChild variant="outline" size="sm">
                  <Link href={VPAY_ROUTES.TESTNET}>Mở Trợ giúp Testnet</Link>
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <form onSubmit={handlePublish} className="space-y-5">
            <div className="grid gap-4 md:grid-cols-2">
              {POLICY_FIELDS.map((field) => {
                const numericVal = Number(formValues[field.key] || 0);
                return (
                  <div
                    key={field.key}
                    className="space-y-2 rounded-xl border border-border bg-surface-low/40 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor={`pol-${field.key}`}>
                        {field.label} (giây)
                      </Label>
                      <Badge variant="outline" className="font-mono-tabular">
                        ≈ {formatDurationVi(numericVal)}
                      </Badge>
                    </div>
                    <Input
                      id={`pol-${field.key}`}
                      type="number"
                      min={field.min}
                      max={2592000}
                      value={formValues[field.key] ?? ""}
                      onChange={(e) =>
                        setFormValues((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      className="font-mono-tabular"
                      required
                    />
                    <p className="text-xs text-vpay-muted">{field.helper}</p>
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
                      onClick={() =>
                        void session.connect().then(() => setNeedsReauth(false))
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

            <div className="flex justify-end">
              <Button type="submit" variant="accent" disabled={publishing}>
                {publishing ? "Đang ban hành..." : "Ban hành chính sách mới"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
