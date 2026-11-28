"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  FileText,
  Gavel,
  Lock,
  Printer,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useLivePolicy } from "@/components/features/public-pages/policy-helper";
import { formatDurationVi } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { LivePolicy } from "@/types/vpay";

interface PolicyDocItem {
  id: string;
  slug: string;
  title: string;
  shortLabel: string;
  version: string;
  summary: string;
  icon: React.ComponentType<{ className?: string }>;
  sections: Array<{ heading: string; body: string }>;
}

function buildPolicies(policy: LivePolicy): PolicyDocItem[] {
  const versionTag = `Policy v${policy.version}`;
  return [
    {
      id: "pol-escrow",
      slug: "chinh-sach-ky-quy-xlm",
      title: "Chính sách Ký quỹ XLM & Hậu kiểm Soroban",
      shortLabel: "Chính sách Ký quỹ",
      version: versionTag,
      summary:
        "Quy định tham số mặc định của hợp đồng ký quỹ XLM trên Stellar Testnet, cửa sổ giữ chỗ, giao hàng và hậu kiểm.",
      icon: ShieldCheck,
      sections: [
        {
          heading: "1. Tài sản ký quỹ và Phí nền tảng",
          body: `VPay vận hành trên mạng ${policy.network ?? "TESTNET"} với tài sản ${policy.asset ?? "XLM"}. Phí nền tảng hiện hành là ${policy.fee ?? "0"}% (0 XLM). Người thực hiện lệnh chỉ trả phí mạng Stellar (gas) hiển thị tại ví Varial.`,
        },
        {
          heading: "2. Thời hạn giữ chỗ & Nạp quỹ",
          body: `Sau khi người mua chấp nhận điều khoản, giao dịch được giữ chỗ (Reserved) trong ${formatDurationVi(policy.reserve)}. Người mua cần ký lệnh fund bằng Varial trước khi hết hạn giữ chỗ.`,
        },
        {
          heading: "3. Thời hạn gửi hàng & Hậu kiểm",
          body: `Người bán có ${formatDurationVi(policy.ship_window)} sau khi Funded để bàn giao hàng cho đơn vị vận chuyển. Khi có xác nhận đã giao (Delivered), cửa sổ hậu kiểm mặc định ${formatDurationVi(policy.inspection)} (hoặc theo cấu hình đơn) sẽ bắt đầu.`,
        },
        {
          heading: "4. Hiệu lực liên kết mời & Thời hạn rà soát",
          body: `Liên kết mời có thời hạn mặc định ${formatDurationVi(policy.invite)}. Các ngoại lệ cần rà soát kỹ thuật có ngưỡng xử lý ${formatDurationVi(policy.review)}.`,
        },
      ],
    },
    {
      id: "pol-arbitration",
      slug: "tranh-chap-va-hoan-tra",
      title: "Quy trình Khiếu nại, Chứng cứ SHA-256 & Hoàn trả hàng",
      shortLabel: "Tranh chấp & Hoàn trả",
      version: versionTag,
      summary:
        "Nguyên tắc đóng băng quỹ on-chain, nộp bằng chứng băm SHA-256 và quy trình trả hàng có giám sát.",
      icon: Gavel,
      sections: [
        {
          heading: "1. Điều kiện mở khiếu nại on-chain",
          body: "Bên mua hoặc bên bán có thể ký lệnh dispute khi giao dịch đang ở trạng thái Funded, CancelPending, Shipped hoặc Inspecting (trước deadline), hoặc khi trạng thái ReturnRequired đã quá hạn.",
        },
        {
          heading: "2. Bằng chứng SHA-256 & Trao đổi",
          body: "Các bên tải lên ảnh/video/PDF (PNG, JPEG, PDF, WebM ≤ 5 MiB). Hệ thống kiểm tra chữ ký định dạng và lưu mã băm SHA-256 bất biến để phục vụ đối chiếu.",
        },
        {
          heading: "3. Phán quyết & Luồng trả hàng",
          body: `Trọng tài viên được quản trị phân công ký lệnh decide trên Soroban để hoàn 100%, giải ngân 100%, chia tỷ lệ hoặc yêu cầu trả hàng (ReturnRequired) trong thời hạn ${formatDurationVi(policy.return_window)}.`,
        },
      ],
    },
    {
      id: "pol-terms",
      slug: "dieu-khoan-su-dung",
      title: "Điều khoản sử dụng Giao thức VPay Testnet",
      shortLabel: "Điều khoản sử dụng",
      version: versionTag,
      summary:
        "Quy định về tư cách tham gia, phạm vi thử nghiệm Stellar Testnet và hiệu lực phiên bản điều khoản.",
      icon: FileText,
      sections: [
        {
          heading: "1. Phạm vi hạ tầng thử nghiệm",
          body: "VPay ghi nhận thỏa thuận giữa hai bên theo phiên bản điều khoản cụ thể (version + hash). Mốc vận chuyển do adapter mô phỏng cung cấp; việc khóa và phân bổ XLM do hợp đồng Soroban thực thi.",
        },
        {
          heading: "2. Bất biến phiên bản điều khoản",
          body: "Khi người bán chỉnh sửa điều khoản (AwaitingBuyer/Reserved), số phiên bản tăng lên và giữ chỗ trước đó được hủy. Người mua luôn xác nhận đúng cặp (version, hash) mới nhất.",
        },
      ],
    },
    {
      id: "pol-privacy",
      slug: "bao-mat-sep53-va-du-lieu",
      title: "Chính sách Xác thực SEP-53 & Tách biệt dữ liệu",
      shortLabel: "Bảo mật SEP-53",
      version: versionTag,
      summary:
        "Cách VPay xác thực không lưu khóa bí mật (Non-custodial) và tách dữ liệu nội bộ khỏi sổ cái Stellar.",
      icon: Lock,
      sections: [
        {
          heading: "1. Không lưu khóa bí mật hay Seed Phrase",
          body: "VPay xác thực phiên làm việc qua chữ ký thông điệp SEP-53 (Ed25519) từ ví Varial và cookie HttpOnly SameSite=Strict. Mọi thao tác quản trị hoặc trọng tài nhạy cảm yêu cầu chữ ký tươi trong vòng 10 phút.",
        },
        {
          heading: "2. Dữ liệu trên sổ cái và ngoài chuỗi",
          body: "Sổ cái Stellar chỉ lưu địa chỉ ví công khai, số stroops XLM, hàm băm điều khoản và mốc thời gian. Ghi chú nội bộ, vận đơn và tệp chứng cứ được phân quyền truy cập chặt chẽ tại máy chủ API.",
        },
      ],
    },
  ];
}

export function PoliciesClient() {
  const { policy, live, loading, reload } = useLivePolicy();
  const allPolicies = useMemo(() => buildPolicies(policy), [policy]);

  const [activePolicyId, setActivePolicyId] = useState<string>("pol-escrow");
  const [keyword, setKeyword] = useState("");
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);

  const activePolicy =
    allPolicies.find((p) => p.id === activePolicyId) ?? allPolicies[0];

  const filteredSections = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return activePolicy.sections;
    return activePolicy.sections.filter(
      (s) =>
        s.heading.toLowerCase().includes(q) || s.body.toLowerCase().includes(q)
    );
  }, [activePolicy, keyword]);

  const handleCopyLink = async () => {
    try {
      const url = `${window.location.origin}${VPAY_ROUTES.POLICIES}#${activePolicy.slug}`;
      await navigator.clipboard.writeText(url);
      setCopiedNotice("Đã sao chép liên kết văn bản chính sách.");
      setTimeout(() => setCopiedNotice(null), 2500);
    } catch {
      setCopiedNotice("Đã tạo liên kết tham chiếu: #" + activePolicy.slug);
      setTimeout(() => setCopiedNotice(null), 2500);
    }
  };

  return (
    <div className="space-y-8">
      {/* Live Policy Strip */}
      <Card className="rounded-2xl border-border bg-surface-lowest p-5 shadow-card sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={live ? "emerald" : "secondary"}>
              {live ? "Tham số Policy trực tiếp (/api/v1/policy)" : "Tham số mặc định"}
            </Badge>
            <Badge variant="outline" className="font-mono-tabular">
              v{policy.version} • {policy.network ?? "TESTNET"} • {policy.asset ?? "XLM"}
            </Badge>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={loading}
            onClick={() => void reload()}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            Làm mới policy
          </Button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {[
            ["Phí nền tảng", `${policy.fee ?? "0"} XLM (0%)`],
            ["Giữ chỗ (Reserve)", formatDurationVi(policy.reserve)],
            ["Hạn gửi hàng", formatDurationVi(policy.ship_window)],
            ["Hậu kiểm mặc định", formatDurationVi(policy.inspection)],
            ["Hạn trả hàng", formatDurationVi(policy.return_window)],
            ["Hạn mời / Rà soát", `${formatDurationVi(policy.invite)} / ${formatDurationVi(policy.review)}`],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl border border-border bg-surface-low p-3">
              <p className="text-[11px] font-medium text-vpay-muted">{k}</p>
              <p className="mt-1 font-mono-tabular text-sm font-bold text-vpay-ink">
                {v}
              </p>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid gap-8 lg:grid-cols-12">
        <aside className="space-y-4 lg:col-span-4">
          <Card className="rounded-2xl border-border bg-surface-lowest p-4 shadow-card lg:sticky lg:top-24">
            <div className="mb-3 px-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Danh mục quy chế giao thức
              </span>
            </div>

            <nav className="space-y-1.5">
              {allPolicies.map((doc) => {
                const Icon = doc.icon ?? Scale;
                const isSelected = doc.id === activePolicy.id;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => {
                      setActivePolicyId(doc.id);
                      setKeyword("");
                    }}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-all",
                      isSelected
                        ? "border-primary bg-primary text-white shadow-sm"
                        : "border-transparent bg-surface-low/50 text-vpay-ink hover:border-border hover:bg-surface-low"
                    )}
                  >
                    <Icon
                      className={cn(
                        "mt-0.5 h-4 w-4 shrink-0",
                        isSelected ? "text-vpay-lime" : "text-vpay-emerald"
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold">
                          {doc.shortLabel}
                        </span>
                        <span
                          className={cn(
                            "font-mono-tabular text-[11px] font-semibold",
                            isSelected ? "text-vpay-lime" : "text-vpay-muted"
                          )}
                        >
                          {doc.version}
                        </span>
                      </div>
                      <p
                        className={cn(
                          "mt-0.5 line-clamp-1 text-[11px]",
                          isSelected ? "text-white/75" : "text-vpay-muted"
                        )}
                      >
                        {doc.summary}
                      </p>
                    </div>
                  </button>
                );
              })}
            </nav>

            <div className="mt-5 rounded-xl border border-border bg-surface-low p-4 text-xs text-vpay-muted">
              <p className="font-semibold text-vpay-ink">
                Mỗi giao dịch lưu bản chụp Policy
              </p>
              <p className="mt-1 leading-relaxed">
                Điều khoản của từng đơn hiển thị đúng phiên bản và mã băm SHA-256
                mà người mua và người bán đã chấp nhận.
              </p>
            </div>
          </Card>
        </aside>

        <div className="space-y-6 lg:col-span-8">
          <Card className="rounded-2xl border-border bg-surface-lowest p-6 shadow-card sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="emerald">{activePolicy.shortLabel}</Badge>
                  <Badge variant="secondary" className="font-mono-tabular">
                    {activePolicy.version}
                  </Badge>
                </div>
                <h2 className="text-2xl font-bold tracking-tight text-vpay-ink">
                  {activePolicy.title}
                </h2>
                <p className="text-sm leading-relaxed text-vpay-muted">
                  {activePolicy.summary}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopyLink}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Sao chép liên kết
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => window.print()}
                >
                  <Printer className="h-3.5 w-3.5" />
                  In văn bản
                </Button>
              </div>
            </div>

            {copiedNotice && (
              <div className="mt-4 flex items-center gap-2 rounded-lg border border-vpay-emerald/30 bg-vpay-emerald/10 px-3.5 py-2 text-xs font-medium text-vpay-emerald-deep">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-vpay-emerald" />
                <span>{copiedNotice}</span>
              </div>
            )}

            <div className="relative mt-5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
              <Input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="Lọc điều khoản trong tài liệu này..."
                className="pl-9 text-sm"
              />
            </div>

            <div className="mt-6 space-y-5">
              {filteredSections.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-vpay-muted">
                  Không có điều khoản nào khớp với từ khóa &ldquo;{keyword}
                  &rdquo;.
                </div>
              ) : (
                filteredSections.map((section) => (
                  <article
                    key={section.heading}
                    className="rounded-xl border border-border/80 bg-surface p-5"
                  >
                    <h3 className="text-base font-bold text-vpay-ink">
                      {section.heading}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-vpay-muted">
                      {section.body}
                    </p>
                  </article>
                ))
              )}
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6">
              <span className="text-xs text-vpay-muted">
                Cần hỗ trợ thêm về quy trình ký quỹ?
              </span>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" asChild>
                  <Link href={VPAY_ROUTES.HELP}>Trung tâm trợ giúp</Link>
                </Button>
                <Button variant="accent" size="sm" asChild>
                  <Link href={VPAY_ROUTES.APP_TX_NEW}>
                    Bắt đầu giao dịch
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
