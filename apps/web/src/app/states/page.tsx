"use client";

import React, { useState } from "react";
import Link from "next/link";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { PublicFooter } from "@/components/layout/PublicFooter";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { useSession } from "@/components/live/session";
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
    label: "Trống",
    httpCode: "200 • Trống",
    usage: "Danh sách giao dịch, thông báo hoặc bộ lọc không có dữ liệu",
  },
  {
    id: "loading",
    label: "Đang tải",
    httpCode: "Skeleton",
    usage: "Chờ ký giao dịch Varial hoặc truy vấn trạng thái hợp đồng",
  },
  {
    id: "error",
    label: "Lỗi 500",
    httpCode: "500 Error",
    usage: "Lỗi kết nối máy chủ đối soát hoặc mạng Stellar Testnet tạm thời",
  },
  {
    id: "offline",
    label: "Ngoại tuyến",
    httpCode: "Network",
    usage: "Thiết bị mất Internet khi đang kiểm tra vận đơn hoặc ký USDC",
  },
  {
    id: "expired",
    label: "Hết hạn",
    httpCode: "410 / Timeout",
    usage: "Thời hạn giữ chỗ hoặc liên kết mời đã hết hiệu lực",
  },
  {
    id: "403",
    label: "403",
    httpCode: "403 Forbidden",
    usage: "Tài khoản không thuộc bên mua, bên bán hoặc người phân xử của đơn",
  },
  {
    id: "404",
    label: "404",
    httpCode: "404 Not Found",
    usage: "Mã giao dịch hoặc đường dẫn không tồn tại",
  },
];

export default function SystemStatesPage() {
  const { user } = useSession();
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
              Toàn bộ trạng thái Trống, Đang tải, Lỗi hệ thống, Mất kết nối, Hết hạn, Từ chối truy cập (403) và Không tìm thấy (404) dùng chung component{" "}
              <code className="font-mono-tabular font-semibold text-vpay-ink">
                StateDisplay
              </code>
              .
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="min-h-9" asChild>
              <Link href="/duong-dan-khong-ton-tai-404">Xem trang 404 thật</Link>
            </Button>
            <Button variant="default" size="sm" className="min-h-9" asChild>
              <Link href={VPAY_ROUTES.DESIGN_SYSTEM}>Xem Design System</Link>
            </Button>
          </div>
        </div>

        <Card className="rounded-xl">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Chọn trạng thái để xem thử</CardTitle>
            <CardDescription>
              Mọi trạng thái giữ nguyên thông điệp bảo vệ: USDC trong hợp đồng ký quỹ vẫn an toàn khi gián đoạn kết nối
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <SegmentedTabs<StateDisplayVariant>
              ariaLabel="Chọn biến thể trạng thái để xem thử"
              size="sm"
              value={selected}
              onValueChange={setSelected}
              items={SHOWCASE_STATES.map((st) => ({
                value: st.id,
                label: st.label,
              }))}
            />

            <StateDisplay
              variant={selected}
              onAction={
                selected === "error" || selected === "offline"
                  ? () => setSimulatedRetryCount((c) => c + 1)
                  : undefined
              }
              secondaryActionLabel={user ? "Về trang tổng quan" : "Về trang chủ"}
              secondaryActionHref={user ? VPAY_ROUTES.APP_DASHBOARD : VPAY_ROUTES.HOME}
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
