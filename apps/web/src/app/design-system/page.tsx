"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Layers,
  Palette,
  Search,
  ShieldCheck,
  Sparkles,
  Type,
} from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { PublicFooter } from "@/components/layout/PublicFooter";
import {
  FinancialEscrowCards,
  InspectionCountdownCard,
  MobileBottomNavPreview,
  SorobanFundPreviewCard,
} from "@/components/features/design-system/DesignSystemWidgets";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { XlmAmount } from "@/components/shared/XlmAmount";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { Timeline } from "@/components/shared/Timeline";
import { SharedTransactionTimeline } from "@/components/shared/SharedTransactionTimeline";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { ALL_ESCROW_PHASES } from "@/components/live/model";
import { VPAY_ROUTES } from "@/lib/routes";
import type { EscrowPhase, TimelineEvent } from "@/types/vpay";

const COLOR_TOKENS = [
  { name: "Primary Carbon", token: "bg-primary", hex: "#151719", role: "CTA chính, Header Admin" },
  { name: "Secondary Lime", token: "bg-vpay-lime", hex: "#E5EF43", role: "Điểm nhấn hành động nhanh" },
  { name: "Emerald Trust", token: "bg-vpay-emerald", hex: "#16865B", role: "An toàn ký quỹ, Xác thực" },
  { name: "Surface Canvas", token: "bg-surface", hex: "#F8F9FF", role: "Nền chính ứng dụng" },
  { name: "Surface Low", token: "bg-surface-low", hex: "#EFF4FF", role: "Vùng phụ, bảng & hover" },
  { name: "Surface Lowest", token: "bg-surface-lowest", hex: "#FFFFFF", role: "Card, Modal, Drawer" },
  { name: "Danger Alert", token: "bg-vpay-danger", hex: "#BA1A1A", role: "Tranh chấp, cảnh báo lỗi" },
  { name: "Border Outline", token: "bg-surface-highest", hex: "#DDE3EE", role: "Đường viền 1px" },
];

const SPACING_SCALE = [
  { label: "4px (p-1 / gap-1)", width: "w-4", usage: "Khoảng cách icon & badge nội dòng" },
  { label: "8px (p-2 / gap-2)", width: "w-8", usage: "Bo góc chuẩn rounded-lg (8px), nhóm nút" },
  { label: "16px (p-4 / gap-4)", width: "w-16", usage: "Padding nội bộ card nhỏ & grid gap" },
  { label: "24px (p-6 / gap-6)", width: "w-24", usage: "Padding card tiêu chuẩn & cột workspace" },
  { label: "32px (p-8 / gap-8)", width: "w-32", usage: "Khoảng cách giữa các section lớn" },
];

const STATIC_DEAL_EXAMPLES: Array<{
  id: string;
  title: string;
  phase: EscrowPhase;
  amountStroops: string;
}> = [
  {
    id: "DEAL-2026-001",
    title: "MacBook Pro 14 M3 Pro 18GB/512GB",
    phase: "Inspecting",
    amountStroops: "2500000000",
  },
  {
    id: "DEAL-2026-002",
    title: "Ống kính Sony FE 24-70mm GM II",
    phase: "Funded",
    amountStroops: "1800000000",
  },
  {
    id: "DEAL-2026-003",
    title: "Bàn phím cơ Custom Keycult No.2",
    phase: "Released",
    amountStroops: "950000000",
  },
];

const STATIC_TIMELINE_EVENTS: TimelineEvent[] = [
  {
    id: "ev-1",
    title: "Khởi tạo thỏa thuận ký quỹ (v1)",
    description: "Người bán thiết lập điều khoản, giá 250 XLM và hậu kiểm 72h.",
    timestamp: "1764115200",
    actor: "SELLER",
    status: "completed",
  },
  {
    id: "ev-2",
    title: "Người mua ký nạp XLM (fund)",
    description: "Hợp đồng Soroban đã xác nhận khóa 250 XLM trên Stellar Testnet.",
    timestamp: "1764201600",
    actor: "STELLAR_CONTRACT",
    status: "completed",
    stellarTxHash: "7e2a1b3c4d5f60718293a4b5c6d7e8f90123456789abcdef",
  },
  {
    id: "ev-3",
    title: "Đã giao hàng — Bắt đầu hậu kiểm 72h",
    description: "Trạng thái chuyển sang Inspecting. Đang chờ người mua nghiệm thu.",
    timestamp: "1764266400",
    actor: "SYSTEM",
    status: "active",
  },
];

export default function DesignSystemPage() {
  const [checkedA, setCheckedA] = useState(true);
  const [checkedB, setCheckedB] = useState(false);
  const [switchEnabled, setSwitchEnabled] = useState(true);

  return (
    <div className="min-h-screen bg-surface text-vpay-ink">
      <PublicHeader />

      <main className="mx-auto max-w-7xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
        <section className="flex flex-col justify-between gap-4 border-b border-border pb-6 lg:flex-row lg:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="emerald">Design System Reference</Badge>
              <Badge variant="outline" className="font-mono-tabular">
                Be Vietnam Pro × JetBrains Mono
              </Badge>
            </div>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-vpay-ink">
              Hệ thống Thiết kế &amp; Thư viện Component VPay
            </h1>
            <p className="mt-1.5 max-w-3xl text-sm text-vpay-muted">
              Chuẩn hóa color tokens, typography scale, spacing 4px, controls,
              thẻ tài chính XLM Testnet, 15 trạng thái EscrowPhase và timeline
              cho Người mua, Người bán, Trọng tài và Quản trị.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href={VPAY_ROUTES.STATES_SHOWCASE}>Xem States Showcase</Link>
            </Button>
            <Button variant="default" size="sm" asChild>
              <Link href={VPAY_ROUTES.APP_DASHBOARD}>Mở App Workspace</Link>
            </Button>
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Palette className="h-5 w-5 text-vpay-emerald" />
            <h2 className="text-xl font-bold">1. Color Tokens (Stitch Light Palette)</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {COLOR_TOKENS.map((c) => (
              <Card key={c.name} className="overflow-hidden">
                <div className={`h-16 w-full border-b border-border ${c.token}`} />
                <CardContent className="p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-vpay-ink">
                      {c.name}
                    </span>
                    <code className="font-mono-tabular text-xs text-vpay-muted">
                      {c.hex}
                    </code>
                  </div>
                  <p className="mt-1 text-xs text-vpay-muted">{c.role}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Type className="h-4 w-4 text-vpay-emerald" />
                2. Typography Scale (Be Vietnam Pro &amp; Tabular Mono)
              </CardTitle>
              <CardDescription>
                Mọi số dư XLM, stroops, mã giao dịch và Tx Hash dùng font-mono-tabular
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="border-b border-border pb-2">
                <span className="text-xs text-vpay-muted">Display / H1 (30px Bold)</span>
                <p className="text-3xl font-bold tracking-tight">
                  Ký quỹ XLM an toàn trên Soroban
                </p>
              </div>
              <div className="border-b border-border pb-2">
                <span className="text-xs text-vpay-muted">H2 Section (20px Bold)</span>
                <p className="text-xl font-bold tracking-tight">
                  Cửa sổ hậu kiểm 72 giờ chuẩn hóa
                </p>
              </div>
              <div className="border-b border-border pb-2">
                <span className="text-xs text-vpay-muted">Body Text (14px Regular)</span>
                <p className="text-sm text-vpay-muted">
                  XLM được khóa trực tiếp trong hợp đồng thông minh cho đến khi
                  người mua xác nhận hài lòng hoặc có phán quyết trọng tài.
                </p>
              </div>
              <div>
                <span className="text-xs text-vpay-muted">Financial Tabular-Nums</span>
                <div className="mt-1 flex flex-wrap items-baseline gap-4">
                  <XlmAmount amount="2500000000" showNetwork size="lg" />
                  <code className="rounded bg-surface-container px-2 py-1 font-mono-tabular text-xs">
                    DEAL-2026-001
                  </code>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Layers className="h-4 w-4 text-vpay-emerald" />
                3. Spacing &amp; Radius Scale (4px Grid)
              </CardTitle>
              <CardDescription>
                Bo góc chuẩn 8px (--radius: 0.5rem), khoảng cách đều bội số 4px
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {SPACING_SCALE.map((sp) => (
                <div key={sp.label} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-mono-tabular font-semibold text-vpay-ink">
                      {sp.label}
                    </span>
                    <span className="text-vpay-muted">{sp.usage}</span>
                  </div>
                  <div className="h-2.5 w-full rounded bg-surface-low">
                    <div className={`h-2.5 rounded bg-vpay-emerald ${sp.width}`} />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>

        <section className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">4. Buttons &amp; Tooltips</CardTitle>
              <CardDescription>Đầy đủ biến thể hành động và kích thước</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Button variant="default">Primary Default</Button>
                <Button variant="accent">Lime Accent CTA</Button>
                <Button variant="emerald">Emerald Trust</Button>
                <Button variant="outline">Outline</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="destructive">Destructive</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="link">Link Action</Button>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Button size="sm">Size SM</Button>
                <Button size="default">Size Default</Button>
                <Button size="lg">Size LG</Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="outline" size="sm">
                      <Info className="h-4 w-4" />
                      Hover xem Tooltip
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Mã băm SHA-256 chứng thực bằng chứng không chỉnh sửa
                  </TooltipContent>
                </Tooltip>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">5. Inputs, Checkboxes, Switch &amp; Tabs</CardTitle>
              <CardDescription>Các thành phần nhập liệu có nhãn rõ ràng</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ds-search">Tìm kiếm mã giao dịch</Label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-vpay-muted" />
                    <Input id="ds-search" placeholder="DEAL-2026-001" className="pl-9" />
                  </div>
                </div>
                <div className="flex items-end justify-between rounded-lg border border-border p-2.5">
                  <Label htmlFor="ds-switch" className="cursor-pointer">
                    Tự đối soát Stellar
                  </Label>
                  <Switch
                    id="ds-switch"
                    checked={switchEnabled}
                    onCheckedChange={setSwitchEnabled}
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={checkedA}
                    onCheckedChange={(v) => setCheckedA(Boolean(v))}
                  />
                  <span>Đã kiểm tra tem niêm phong</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={checkedB}
                    onCheckedChange={(v) => setCheckedB(Boolean(v))}
                  />
                  <span>Xác nhận số Serial trùng khớp</span>
                </label>
              </div>

              <Tabs defaultValue="buyer">
                <TabsList>
                  <TabsTrigger value="buyer">Người mua</TabsTrigger>
                  <TabsTrigger value="seller">Người bán</TabsTrigger>
                  <TabsTrigger value="arb">Trọng tài</TabsTrigger>
                </TabsList>
                <TabsContent value="buyer" className="rounded-lg border border-border bg-surface-low/50 p-3 text-xs text-vpay-muted">
                  Tab Người mua: Hiển thị đồng hồ hậu kiểm 72h và nút ký release / dispute.
                </TabsContent>
                <TabsContent value="seller" className="rounded-lg border border-border bg-surface-low/50 p-3 text-xs text-vpay-muted">
                  Tab Người bán: Khai báo vận đơn outbound và theo dõi giải ngân XLM.
                </TabsContent>
                <TabsContent value="arb" className="rounded-lg border border-border bg-surface-low/50 p-3 text-xs text-vpay-muted">
                  Tab Trọng tài: Đối soát bằng chứng SHA-256 và ký lệnh decide trên Soroban.
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </section>

        <section className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">6. Badges &amp; 15 Trạng thái EscrowPhase</CardTitle>
              <CardDescription>StatusBadge đồng nhất cho hợp đồng Soroban</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {ALL_ESCROW_PHASES.map((phase) => (
                  <StatusBadge key={phase} status={phase} />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Badge variant="default">Default</Badge>
                <Badge variant="accent">Lime Accent</Badge>
                <Badge variant="emerald">Emerald</Badge>
                <Badge variant="warning">Warning</Badge>
                <Badge variant="destructive">Danger</Badge>
                <StellarTxBadge hash="7e2a1b3c4d5f60718293a4b5c6d7e8f90123456789abcdef" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">7. Alerts (Thông báo ngữ cảnh)</CardTitle>
              <CardDescription>Nhấn mạnh bảo vệ ký quỹ XLM và cảnh báo SLA</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              <Alert variant="emerald">
                <ShieldCheck className="h-4 w-4" />
                <AlertTitle>Emerald Trust</AlertTitle>
                <AlertDescription>
                  XLM đang được khóa an toàn trong hợp đồng Soroban trên Stellar Testnet.
                </AlertDescription>
              </Alert>
              <Alert variant="warning">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Cảnh báo SLA</AlertTitle>
                <AlertDescription>
                  Còn 18 giờ trong cửa sổ hậu kiểm 72 giờ.
                </AlertDescription>
              </Alert>
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Tranh chấp đang đóng băng</AlertTitle>
                <AlertDescription>
                  Hợp đồng tạm ngưng giải ngân chờ Trọng tài phân xử on-chain.
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        </section>

        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-vpay-emerald" />
            <h2 className="text-xl font-bold">
              8. Thẻ tài chính XLM, Đồng hồ 72h, Thẻ Ký quỹ &amp; Mobile Nav
            </h2>
          </div>
          <FinancialEscrowCards />
          <div className="grid gap-6 lg:grid-cols-3">
            <InspectionCountdownCard />
            <SorobanFundPreviewCard />
            <div className="flex flex-col justify-center">
              <MobileBottomNavPreview />
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-bold">9. Data Table (Bảng giao dịch XLM)</h2>
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mã giao dịch</TableHead>
                    <TableHead>Sản phẩm</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead className="text-right">Giá trị XLM</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {STATIC_DEAL_EXAMPLES.map((tx) => (
                    <TableRow key={tx.id}>
                      <TableCell className="font-mono-tabular font-semibold">
                        {tx.id}
                      </TableCell>
                      <TableCell className="max-w-xs truncate">{tx.title}</TableCell>
                      <TableCell>
                        <StatusBadge status={tx.phase} />
                      </TableCell>
                      <TableCell className="text-right">
                        <XlmAmount amount={tx.amountStroops} size="sm" />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-bold">
            10. Timeline Sự kiện &amp; Vòng đời 10 bước / 15 pha Soroban
          </h2>
          <div className="grid gap-6 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Timeline chi tiết đơn hàng</CardTitle>
                <CardDescription>Đơn mẫu DEAL-2026-001</CardDescription>
              </CardHeader>
              <CardContent>
                <Timeline events={STATIC_TIMELINE_EVENTS} />
              </CardContent>
            </Card>
            <div className="lg:col-span-2">
              <SharedTransactionTimeline
                currentStatus="Inspecting"
                txCode="DEAL-2026-001"
                compact
              />
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-bold">11. Skeletons &amp; Empty / Error States</h2>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Loading Skeleton Pattern</CardTitle>
                <CardDescription>Hiển thị trong lúc chờ tải dữ liệu ký quỹ</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center gap-3">
                  <Skeleton className="h-10 w-10 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                </div>
                <Skeleton className="h-20 w-full" />
                <div className="grid grid-cols-2 gap-3">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              </CardContent>
            </Card>

            <StateDisplay variant="empty" compact />
          </div>
        </section>

        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-lowest p-4 text-xs text-vpay-muted">
          <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
          <span>
            VPay Design System • Stitch Light Palette &amp; Stellar Testnet XLM
          </span>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
