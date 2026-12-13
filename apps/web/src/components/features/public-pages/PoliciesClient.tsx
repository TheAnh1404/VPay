"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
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
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TechDetails } from "@/components/shared/TechDetails";
import { useLivePolicy } from "@/components/features/public-pages/policy-helper";
import { useSession } from "@/components/live/session";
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
  techSummary: string;
  icon: React.ComponentType<{ className?: string }>;
  sections: Array<{ heading: string; body: string }>;
}

function buildPolicies(policy: LivePolicy): PolicyDocItem[] {
  const versionTag = `Quy chế v${policy.version}`;
  const asset = (policy.asset || "USDC").toUpperCase();
  const network = policy.network ?? "TESTNET";

  return [
    {
      id: "pol-escrow",
      slug: "chinh-sach-ky-quy",
      title: `Chính sách Ký quỹ ${asset} & Hậu kiểm`,
      shortLabel: "Chính sách Ký quỹ",
      version: versionTag,
      summary: `Quy định tham số mặc định cho giao dịch ký quỹ ${asset} (hỗ trợ niêm yết VND), thời hạn giữ chỗ, gửi hàng và hậu kiểm.`,
      techSummary: `Mạng ${network} • Tài sản chính: ${asset} (hỗ trợ hợp đồng XLM cũ). Dữ liệu tham số đồng bộ trực tiếp từ API chính sách của máy chủ VPay.`,
      icon: ShieldCheck,
      sections: [
        {
          heading: "1. Tài sản ký quỹ, phí nền tảng và phí mạng",
          body: `VPay vận hành ký quỹ chính bằng ${asset} (hỗ trợ định giá theo VND và khóa tỷ giá trước khi nạp) trên mạng ${network}. Phí nền tảng hiện hành là ${policy.fee ?? "0"}% (0 ${asset}). Người thực hiện lệnh chỉ trả phí mạng Stellar ước tính ~0,1 XLM / lệnh (cùng khoản dự trữ 0,5 XLM hoàn lại được khi bật nhận USDC lần đầu).`,
        },
        {
          heading: "2. Thời hạn giữ chỗ & Nạp quỹ",
          body: `Sau khi người mua chấp nhận điều khoản, giao dịch được giữ chỗ trong ${formatDurationVi(policy.reserve)}. Người mua cần xác nhận nạp quỹ bằng ví Varial trước khi hết hạn giữ chỗ.`,
        },
        {
          heading: "3. Thời hạn gửi hàng & Hậu kiểm",
          body: `Người bán có ${formatDurationVi(policy.ship_window)} sau khi tiền đã khóa để bàn giao hàng cho đơn vị vận chuyển. Khi đơn hàng được giao thành công, cửa sổ hậu kiểm mặc định ${formatDurationVi(policy.inspection)} (hoặc theo cấu hình đơn) sẽ bắt đầu.`,
        },
        {
          heading: "4. Hiệu lực liên kết mời & Thời hạn rà soát",
          body: `Liên kết mời có thời hạn mặc định ${formatDurationVi(policy.invite)}. Các ngoại lệ cần rà soát có ngưỡng xử lý ${formatDurationVi(policy.review)}.`,
        },
      ],
    },
    {
      id: "pol-arbitration",
      slug: "tranh-chap-va-hoan-tra",
      title: "Quy trình Khiếu nại, Chứng cứ & Hoàn trả hàng",
      shortLabel: "Khiếu nại & Trả hàng",
      version: versionTag,
      summary:
        "Nguyên tắc tạm giữ tiền ký quỹ, nộp bằng chứng toàn vẹn, bỏ phiếu Hội đồng Cộng đồng và phán quyết Trọng tài viên.",
      techSummary:
        "Trạng thái đóng băng giải ngân cho các pha Funded, CancelPending, Shipped, Inspecting và ReturnRequired quá hạn. Bằng chứng được băm SHA-256.",
      icon: Gavel,
      sections: [
        {
          heading: "1. Điều kiện mở khiếu nại",
          body: "Bên mua hoặc bên bán có thể mở khiếu nại khi giao dịch đã nạp quỹ, đang giao hoặc đang trong thời hạn hậu kiểm (trước khi hết hạn), hoặc khi yêu cầu trả hàng đã quá hạn xác nhận.",
        },
        {
          heading: "2. Bằng chứng & Thương lượng hai bên",
          body: "Các bên tải lên ảnh, video hoặc tài liệu PDF (PNG, JPEG, PDF, WebM ≤ 5 MiB). Hệ thống tự động kiểm tra định dạng và gắn dấu vân tay toàn vẹn để chống chỉnh sửa, đồng thời cho phép đề xuất chia tiền trực tiếp.",
        },
        {
          heading: "3. Hội đồng Cộng đồng & Phán quyết Trọng tài viên",
          body: `Hồ sơ cần phân xử được Hội đồng Cộng đồng (9 thành viên) xem xét và bỏ phiếu khách quan; sau đó Trọng tài viên VPay xác nhận phán quyết cuối cùng (hoàn tiền 100%, giải ngân 100%, chia tiền theo tỷ lệ hoặc yêu cầu trả hàng trong ${formatDurationVi(policy.return_window)}).`,
        },
      ],
    },
    {
      id: "pol-terms",
      slug: "dieu-khoan-su-dung",
      title: "Điều khoản sử dụng Giao thức VPay",
      shortLabel: "Điều khoản sử dụng",
      version: versionTag,
      summary:
        "Quy định về tư cách tham gia, phạm vi mạng thử nghiệm và tính bất biến của phiên bản điều khoản.",
      techSummary:
        "Mỗi điều khoản lưu cặp (version, SHA-256 hash) trên hợp đồng Soroban để đảm bảo hai bên ký đúng một bản thỏa thuận.",
      icon: FileText,
      sections: [
        {
          heading: "1. Phạm vi hạ tầng hiện hành",
          body: `VPay ghi nhận thỏa thuận giữa hai bên theo phiên bản điều khoản cố định. Mốc giao nhận được đồng bộ từ trạng thái vận chuyển; việc khóa và phân bổ ${asset} do hợp đồng thông minh thực thi tự động.`,
        },
        {
          heading: "2. Chống sửa đổi lén sau khi đã xem",
          body: "Nếu người bán chỉnh sửa điều khoản trước khi nạp tiền, phiên bản điều khoản sẽ tự động tăng lên và hủy các giữ chỗ cũ. Người mua luôn kiểm tra và xác nhận đúng phiên bản điều khoản mới nhất.",
        },
      ],
    },
    {
      id: "pol-privacy",
      slug: "bao-mat-du-lieu",
      title: "Chính sách Bảo mật Ví & Dữ liệu Giao dịch",
      shortLabel: "Bảo mật & Quyền riêng tư",
      version: versionTag,
      summary:
        "Cách VPay xác thực an toàn mà không giữ khóa bí mật ví của người dùng, và tách biệt dữ liệu riêng tư.",
      techSummary:
        "Xác thực ví qua chuẩn SEP-53 (Ed25519) và cookie HttpOnly SameSite=Strict. Sổ cái công khai chỉ lưu địa chỉ ví, số base units (10⁻⁷) và hàm băm điều khoản.",
      icon: Lock,
      sections: [
        {
          heading: "1. Không bao giờ lưu khóa bí mật hay cụm từ khôi phục",
          body: "Bạn giữ toàn quyền kiểm soát ví Varial của mình. VPay chỉ yêu cầu chữ ký xác nhận khi đăng nhập hoặc thực hiện giao dịch; thao tác quản trị và phân xử nhạy cảm yêu cầu xác thực lại trong 10 phút gần nhất.",
        },
        {
          heading: "2. Tách biệt dữ liệu công khai và thông tin riêng tư",
          body: "Dữ liệu công khai chỉ ghi nhận mã giao dịch, số tiền khóa và dấu vân tay điều khoản. Địa chỉ giao hàng, ghi chú trao đổi và tệp bằng chứng được bảo vệ phân quyền riêng cho đúng các bên liên quan.",
        },
      ],
    },
  ];
}

export function PoliciesClient() {
  const { policy, live, loading, error, reload } = useLivePolicy();
  const { user } = useSession();
  const allPolicies = useMemo(() => buildPolicies(policy), [policy]);

  const [activePolicyId, setActivePolicyId] = useState<string>("pol-escrow");
  const [keyword, setKeyword] = useState("");
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handlePolicyTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      nextIdx = (idx + 1) % allPolicies.length;
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      nextIdx = (idx - 1 + allPolicies.length) % allPolicies.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = allPolicies.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setActivePolicyId(allPolicies[nextIdx].id);
      setKeyword("");
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const activePolicy =
    allPolicies.find((p) => p.id === activePolicyId) ?? allPolicies[0];

  const assetCode = (policy.asset || "USDC").toUpperCase();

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
      {error && (
        <Alert variant="warning">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              Không tải được quy chế trực tiếp từ máy chủ ({error}). Đang hiển thị tham số mặc định.
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9"
              disabled={loading}
              onClick={() => void reload()}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Live Policy Strip */}
      <Card className="rounded-xl border-border bg-surface-lowest p-5 shadow-card sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={live ? "emerald" : "secondary"}>
              {live ? "Tham số quy chế đang áp dụng" : "Tham số mặc định"}
            </Badge>
            <Badge variant="outline" className="font-mono-tabular">
              v{policy.version} • {policy.network ?? "TESTNET"} • {assetCode}
            </Badge>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-9"
            disabled={loading}
            onClick={() => void reload()}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            Làm mới
          </Button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {[
            ["Phí nền tảng", `${policy.fee ?? "0"}% (0 ${assetCode})`],
            ["Giữ chỗ", formatDurationVi(policy.reserve)],
            ["Hạn gửi hàng", formatDurationVi(policy.ship_window)],
            ["Hậu kiểm mặc định", formatDurationVi(policy.inspection)],
            ["Hạn trả hàng", formatDurationVi(policy.return_window)],
            [
              "Hạn mời / Rà soát",
              `${formatDurationVi(policy.invite)} / ${formatDurationVi(policy.review)}`,
            ],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl border border-border bg-surface-low p-3">
              <p className="text-xs font-medium text-vpay-muted">{k}</p>
              <p className="mt-1 font-mono-tabular text-sm font-bold text-vpay-ink">
                {v}
              </p>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid gap-8 lg:grid-cols-12">
        <aside className="space-y-4 lg:col-span-4">
          <Card className="rounded-xl border-border bg-surface-lowest p-4 shadow-card lg:sticky lg:top-24">
            <div className="mb-3 px-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Danh mục quy chế giao thức
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Danh mục tài liệu chính sách"
              className="space-y-1.5"
            >
              {allPolicies.map((doc, idx) => {
                const Icon = doc.icon ?? Scale;
                const isSelected = doc.id === activePolicy.id;
                return (
                  <button
                    key={doc.id}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    id={`policy-tab-${doc.id}`}
                    type="button"
                    role="tab"
                    tabIndex={isSelected ? 0 : -1}
                    aria-selected={isSelected}
                    aria-controls="policy-doc-panel"
                    onClick={() => {
                      setActivePolicyId(doc.id);
                      setKeyword("");
                    }}
                    onKeyDown={(e) => handlePolicyTabKeyDown(e, idx)}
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
                          "mt-0.5 line-clamp-1 text-xs",
                          isSelected ? "text-white/75" : "text-vpay-muted"
                        )}
                      >
                        {doc.summary}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 rounded-xl border border-border bg-surface-low p-4 text-xs text-vpay-muted">
              <p className="font-semibold text-vpay-ink">
                Mỗi giao dịch lưu bản chụp quy chế riêng
              </p>
              <p className="mt-1 leading-relaxed">
                Điều khoản của từng đơn giữ nguyên đúng phiên bản mà người mua và người bán đã chấp nhận, không bị ảnh hưởng khi quy chế chung thay đổi sau đó.
              </p>
            </div>
          </Card>
        </aside>

        <div
          id="policy-doc-panel"
          role="tabpanel"
          aria-labelledby={`policy-tab-${activePolicy.id}`}
          className="space-y-6 lg:col-span-8"
        >
          <Card className="rounded-xl border-border bg-surface-lowest p-6 shadow-card sm:p-8">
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
                  className="min-h-9"
                  onClick={handleCopyLink}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Sao chép liên kết
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-9"
                  onClick={() => window.print()}
                >
                  <Printer className="h-3.5 w-3.5" />
                  In văn bản
                </Button>
              </div>
            </div>

            {copiedNotice && (
              <div
                role="status"
                className="mt-4 flex items-center gap-2 rounded-lg border border-vpay-emerald/30 bg-vpay-emerald/10 px-3.5 py-2 text-xs font-medium text-vpay-emerald-deep"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-vpay-emerald" />
                <span>{copiedNotice}</span>
              </div>
            )}

            <div className="relative mt-5">
              <Label htmlFor="policy-keyword" className="sr-only">
                Lọc điều khoản trong tài liệu này
              </Label>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
              <Input
                id="policy-keyword"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="Lọc điều khoản trong tài liệu này..."
                aria-label="Lọc điều khoản trong tài liệu này"
                className="pl-9 text-sm"
              />
            </div>

            <div className="mt-6 space-y-4">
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

              <TechDetails summary="Chi tiết kỹ thuật tài liệu này">
                {activePolicy.techSummary}
              </TechDetails>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6">
              <span className="text-xs text-vpay-muted">
                Cần hỗ trợ thêm về quy trình ký quỹ?
              </span>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" className="min-h-9" asChild>
                  <Link href={VPAY_ROUTES.HELP}>Trung tâm trợ giúp</Link>
                </Button>
                <Button variant="accent" size="sm" className="min-h-9" asChild>
                  <Link href={VPAY_ROUTES.APP_TX_NEW}>
                    {user ? "Bắt đầu giao dịch" : "Bắt đầu giao dịch (cần đăng nhập)"}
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
