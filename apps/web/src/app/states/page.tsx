"use client";

import React, { useState } from "react";
import Link from "next/link";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { PublicFooter } from "@/components/layout/PublicFooter";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { VPAY_ROUTES } from "@/lib/routes";
import type { StateDisplayVariant } from "@/types/vpay";

const SHOWCASE_STATES: Array<{
  id: StateDisplayVariant;
  label: string;
  httpCode: string;
  usage: string;
}> = [
  {
    id: "empty",
    label: "Empty State",
    httpCode: "200 • Trống",
    usage: "Danh sách giao dịch, thông báo hoặc bộ lọc không có dữ liệu",
  },
  {
    id: "loading",
    label: "Loading Skeleton",
    httpCode: "Đang tải",
    usage: "Chờ ký giao dịch Varial hoặc truy vấn trạng thái hợp đồng Soroban",
  },
  {
    id: "error",
    label: "Lỗi hệ thống (500)",
    httpCode: "500 Error",
    usage: "Lỗi kết nối máy chủ đối soát hoặc nút mạng Stellar Testnet tạm thời",
  },
  {
    id: "offline",
    label: "Mất kết nối (Offline)",
    httpCode: "Network",
    usage: "Thiết bị người dùng mất Internet khi đang kiểm tra vận đơn hoặc ký XLM",
  },
  {
    id: "expired",
    label: "Phiên hết hạn (Expired)",
    httpCode: "410 / Timeout",
    usage: "Thời hạn giữ chỗ (reserved_until) hoặc liên kết mời đã hết hiệu lực",
  },
  {
    id: "403",
    label: "Từ chối truy cập (403)",
    httpCode: "403 Forbidden",
    usage: "Ví Varial không thuộc bên mua, bên bán, trọng tài được giao hoặc quản trị",
  },
  {
    id: "404",
    label: "Không tìm thấy (404)",
    httpCode: "404 Not Found",
    usage: "Mã giao dịch hoặc đường dẫn không tồn tại",
  },
];

export default function SystemStatesPage() {
  const [selected, setSelected] = useState<StateDisplayVariant>("empty");
  const [simulatedRetryCount, setSimulatedRetryCount] = useState(0);

  return (
    <div className="min-h-screen bg-surface text-vpay-ink">
      <PublicHeader />

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="emerald">System States</Badge>
              <Badge variant="outline" className="font-mono-tabular">
                StateDisplay Component
              </Badge>
            </div>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-vpay-ink">
              Thư viện Trạng thái Hệ thống VPay
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-vpay-muted">
              Toàn bộ trạng thái Empty, Loading Skeleton, Error 500, Offline,
              Expired, 403 Forbidden và 404 Not Found dùng chung component{" "}
              <code className="font-mono-tabular font-semibold text-vpay-ink">
                StateDisplay
              </code>
              .
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/duong-dan-khong-ton-tai-404">Xem trang 404 thật</Link>
            </Button>
            <Button variant="default" size="sm" asChild>
              <Link href={VPAY_ROUTES.DESIGN_SYSTEM}>Xem Design System</Link>
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Chọn trạng thái để xem thử</CardTitle>
            <CardDescription>
              Mọi trạng thái giữ nguyên thông điệp bảo vệ: XLM trong hợp đồng Soroban vẫn an toàn khi gián đoạn kết nối
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {SHOWCASE_STATES.map((st) => (
                <Button
                  key={st.id}
                  type="button"
                  size="sm"
                  variant={selected === st.id ? "default" : "outline"}
                  onClick={() => setSelected(st.id)}
                >
                  {st.label}
                </Button>
              ))}
            </div>

            <StateDisplay
              variant={selected}
              onAction={
                selected === "error" || selected === "offline"
                  ? () => setSimulatedRetryCount((c) => c + 1)
                  : undefined
              }
              secondaryActionLabel="Về trang tổng quan"
              secondaryActionHref={VPAY_ROUTES.APP_DASHBOARD}
            />

            {simulatedRetryCount > 0 && (
              <p className="text-center font-mono-tabular text-xs text-vpay-emerald">
                Đã kích hoạt thử lại kết nối lần #{simulatedRetryCount}
              </p>
            )}
          </CardContent>
        </Card>

        <section className="space-y-4">
          <h2 className="text-lg font-bold text-vpay-ink">
            Danh mục đầy đủ 7 biến thể trạng thái (Compact Mode)
          </h2>
          <div className="grid gap-5 md:grid-cols-2">
            {SHOWCASE_STATES.map((st) => (
              <div key={st.id} className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-sm font-semibold text-vpay-ink">
                    {st.label}
                  </span>
                  <Badge variant="secondary" className="font-mono-tabular text-[11px]">
                    {st.httpCode}
                  </Badge>
                </div>
                <p className="px-1 text-xs text-vpay-muted">{st.usage}</p>
                <StateDisplay
                  variant={st.id}
                  compact
                  onAction={
                    st.id === "error" || st.id === "offline"
                      ? () => setSelected(st.id)
                      : undefined
                  }
                />
              </div>
            ))}
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
