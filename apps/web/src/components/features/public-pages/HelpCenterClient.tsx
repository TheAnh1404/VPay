"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronDown,
  FileSearch,
  HelpCircle,
  Search,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { TechDetails } from "@/components/shared/TechDetails";
import { useSession } from "@/components/live/session";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

type HelpCategory =
  | "ALL"
  | "AUTH"
  | "ESCROW"
  | "INSPECTION"
  | "DISPUTE"
  | "STELLAR";

interface HelpArticle {
  id: string;
  category: Exclude<HelpCategory, "ALL">;
  categoryLabel: string;
  title: string;
  readTime: string;
  summary: string;
  steps: string[];
  techNote?: string;
  actionLabel: string;
  actionHref: string;
  requiresAuth?: boolean;
}

interface LiveFaqItem {
  id: string;
  category: Exclude<HelpCategory, "ALL">;
  categoryLabel: string;
  question: string;
  answer: string;
}

const CATEGORY_OPTIONS: Array<{
  id: HelpCategory;
  label: string;
}> = [
  { id: "ALL", label: "Tất cả" },
  { id: "AUTH", label: "Ví & Tài khoản" },
  { id: "ESCROW", label: "Ký quỹ USDC" },
  { id: "INSPECTION", label: "Hậu kiểm 72 giờ" },
  { id: "DISPUTE", label: "Khiếu nại & Trả hàng" },
  { id: "STELLAR", label: "Đối soát & Biên nhận" },
];

const HELP_ARTICLES: HelpArticle[] = [
  {
    id: "art-varial",
    category: "AUTH",
    categoryLabel: "Ví & Tài khoản",
    title: "Cách kết nối ví Varial trên Stellar Testnet",
    readTime: "2 phút đọc",
    summary:
      "Hướng dẫn bật mạng Testnet, cấp quyền đọc địa chỉ và ký xác nhận tài khoản không tốn phí mạng.",
    steps: [
      "Cài đặt hoặc mở khóa tiện ích mở rộng ví Varial (Freighter) trên trình duyệt.",
      "Chuyển mạng trong ví sang Stellar Testnet.",
      "Mở trang Đăng nhập VPay, chọn tab Ví Varial (hoặc đăng nhập bằng Email rồi vào mục Thiết lập ví) và ký xác nhận.",
      "Nếu đổi máy hoặc hết phiên, chỉ cần ký lại bằng đúng địa chỉ ví đã dùng.",
    ],
    techNote:
      "Xác thực sử dụng chuẩn chữ ký SEP-53 (Ed25519) trên mạng Test SDF Network ; September 2015.",
    actionLabel: "Mở trang đăng nhập VPay",
    actionHref: VPAY_ROUTES.LOGIN,
  },
  {
    id: "art-join-fund",
    category: "ESCROW",
    categoryLabel: "Ký quỹ USDC",
    title: "Hướng dẫn Người mua xem lời mời, giữ chỗ và nạp ký quỹ USDC",
    readTime: "3 phút đọc",
    summary:
      "Quy trình từ lúc nhận liên kết mời 64 ký tự tới khi khoản tiền USDC được khóa an toàn cho giao dịch.",
    steps: [
      "Dán mã mời hoặc đường dẫn tại trang Tham gia (/join) để xem thông số hàng hóa, giá trị USDC (hoặc quy đổi VND) và các mốc thời gian.",
      "Đăng nhập bằng Email hoặc ví Varial để xem toàn bộ điều khoản giao dịch.",
      "Đánh dấu đồng ý và bấm Chấp nhận để giữ chỗ tạm thời.",
      "Tại màn hình thanh toán, kiểm tra tỷ giá (nếu niêm yết VND) và bấm Ký nạp ký quỹ bằng ví Varial.",
    ],
    techNote:
      "Thao tác ký nạp khóa USDC vào hợp đồng thông minh Soroban; phí mạng Stellar ước tính ~0,1 XLM / lệnh.",
    actionLabel: "Nhập mã mời ngay",
    actionHref: VPAY_ROUTES.JOIN_ROOT,
  },
  {
    id: "art-unbox",
    category: "INSPECTION",
    categoryLabel: "Hậu kiểm 72 giờ",
    title: "Quy trình giao nhận và đồng hồ hậu kiểm mặc định 72 giờ",
    readTime: "4 phút đọc",
    summary:
      "Cách theo dõi vận đơn và quyền xác nhận giải ngân hoặc mở khiếu nại trong thời hạn hậu kiểm.",
    steps: [
      "Sau khi tiền ký quỹ đã được khóa, người bán đóng gói và khai báo mã vận đơn giao hàng.",
      "Khi đơn hàng được xác nhận đã giao tới nơi, giao dịch chuyển sang giai đoạn Hậu kiểm.",
      "Người mua kiểm tra thực tế sản phẩm trong thời hạn hậu kiểm (mặc định 72 giờ).",
      "Nếu hài lòng, người mua xác nhận giải ngân cho người bán; nếu có lỗi hoặc sai mô tả, mở khiếu nại trước khi hết hạn.",
    ],
    techNote:
      "Chuyển pha từ Funded -> Shipped -> Inspecting được đồng bộ tự động trước khi thực hiện release hoặc dispute.",
    actionLabel: "Xem danh sách Giao dịch",
    actionHref: VPAY_ROUTES.APP_TRANSACTIONS(),
    requiresAuth: true,
  },
  {
    id: "art-dispute",
    category: "DISPUTE",
    categoryLabel: "Khiếu nại & Trả hàng",
    title: "Nộp bằng chứng, thương lượng và xử lý trả hàng hoàn tiền",
    readTime: "4 phút đọc",
    summary:
      "Cách tải ảnh/video/PDF bằng chứng, đề xuất chia tiền hoặc theo dõi Hội đồng Cộng đồng & Trọng tài viên phân xử.",
    steps: [
      "Mở khiếu nại trước khi hết hạn hậu kiểm để tạm giữ toàn bộ số tiền ký quỹ.",
      "Tải lên ảnh, video hoặc tài liệu PDF (tối đa 5 MiB/tệp) — hệ thống tự động tạo mã toàn vẹn để chống chỉnh sửa.",
      "Hai bên có thể trao đổi hoặc gửi đề xuất hoàn tiền / chia tiền trực tiếp trong đơn.",
      "Nếu cần phân xử, Hội đồng Cộng đồng (9 thành viên) xem xét bỏ phiếu và Trọng tài viên xác nhận phán quyết cuối cùng (kể cả yêu cầu trả hàng hoàn tiền).",
    ],
    techNote:
      "Tệp bằng chứng được kiểm tra định dạng thực (magic bytes) và lưu kèm mã băm SHA-256.",
    actionLabel: "Mở mục Khiếu nại",
    actionHref: VPAY_ROUTES.APP_DISPUTES,
    requiresAuth: true,
  },
  {
    id: "art-stellar",
    category: "STELLAR",
    categoryLabel: "Đối soát & Biên nhận",
    title: "Kiểm tra giao dịch đang chờ xác nhận bằng Đối soát",
    readTime: "2 phút đọc",
    summary:
      "Phải làm gì khi giao dịch vừa ký xong nhưng trình duyệt mất kết nối hoặc trạng thái chưa cập nhật ngay.",
    steps: [
      "Mở chi tiết giao dịch trong Bảng điều khiển hoặc trang Thanh toán đang dở.",
      "Kiểm tra trạng thái và mã giao dịch đã ký trước khi thao tác lại để tránh ký trùng.",
      "Bấm nút Đối soát để hệ thống kiểm tra lại trạng thái thực tế đã ghi nhận trên mạng lưới.",
      "Xem biên nhận và liên kết đối chiếu công khai trong mục Ví & biên nhận.",
    ],
    techNote:
      "Hàm đối soát đồng bộ trạng thái từ hợp đồng Soroban và biên nhận trên Stellar Explorer Testnet.",
    actionLabel: "Mở Ví & Biên nhận",
    actionHref: VPAY_ROUTES.APP_FINANCE,
    requiresAuth: true,
  },
  {
    id: "art-recovery",
    category: "AUTH",
    categoryLabel: "Ví & Tài khoản",
    title: "Khôi phục quyền truy cập khi đổi thiết bị hoặc mất phiên",
    readTime: "2 phút đọc",
    summary:
      "Cách khôi phục ví Varial trên thiết bị mới hoặc liên kết lại ví với tài khoản Email của bạn.",
    steps: [
      "Khôi phục địa chỉ ví Stellar ngay trong ứng dụng hoặc tiện ích ví Varial (không nhập cụm từ bí mật lên web).",
      "Đảm bảo ví đang chọn mạng Stellar Testnet.",
      "Truy cập trang Khôi phục ví (/recovery) hoặc Đăng nhập để ký xác nhận lại.",
    ],
    actionLabel: "Mở trang Khôi phục ví",
    actionHref: VPAY_ROUTES.RECOVERY,
  },
];

const HELP_FAQS: LiveFaqItem[] = [
  {
    id: "hfaq-1",
    category: "AUTH",
    categoryLabel: "Ví & Tài khoản",
    question: "Tôi cần chuẩn bị gì trong ví Varial để giao dịch USDC?",
    answer:
      "Ngoài số USDC cần ký quỹ (nếu là người mua), ví cần một lượng nhỏ XLM để trả phí mạng Stellar (~0,1 XLM / lệnh ký) và khoảng 0,5 XLM dự trữ có thể hoàn lại khi bật nhận USDC lần đầu. Bạn có thể kiểm tra và nhận XLM thử nghiệm tại trang Chuẩn bị ví Testnet.",
  },
  {
    id: "hfaq-2",
    category: "ESCROW",
    categoryLabel: "Ký quỹ USDC",
    question: "Nếu người mua giữ chỗ nhưng chưa hoàn tất nạp tiền thì sao?",
    answer:
      "Thời gian giữ chỗ mặc định là 15 phút. Nếu hết hạn giữ chỗ hoặc người mua chủ động rời giao dịch, đơn hàng tự động mở lại trạng thái chờ người mua tiếp theo.",
  },
  {
    id: "hfaq-3",
    category: "INSPECTION",
    categoryLabel: "Hậu kiểm 72 giờ",
    question: "Tôi có thể hủy giao dịch sau khi đã nạp tiền ký quỹ không?",
    answer:
      "Khi tiền đã khóa nhưng người bán chưa bàn giao hàng cho đơn vị vận chuyển, người mua có thể gửi yêu cầu hủy giao dịch để được hoàn tiền 100%.",
  },
  {
    id: "hfaq-4",
    category: "DISPUTE",
    categoryLabel: "Khiếu nại & Trả hàng",
    question: "Định dạng bằng chứng nào được chấp nhận khi có khiếu nại?",
    answer:
      "Hệ thống chấp nhận ảnh PNG, JPEG, tài liệu PDF và video WebM với dung lượng tối đa 5 MiB mỗi tệp, kèm kiểm tra toàn vẹn dữ liệu chống chỉnh sửa.",
  },
  {
    id: "hfaq-5",
    category: "STELLAR",
    categoryLabel: "Đối soát & Biên nhận",
    question: "Làm sao biết chắc tiền đã được khóa đúng giao dịch của tôi?",
    answer:
      "Mỗi giao dịch đã khóa đều có biên nhận xác nhận và liên kết kiểm chứng công khai trên mạng lưới Stellar để cả người mua và người bán tự kiểm tra bất cứ lúc nào.",
  },
];

export function HelpCenterClient() {
  const { user } = useSession();
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<HelpCategory>("ALL");
  const [openFaqId, setOpenFaqId] = useState<string | null>(HELP_FAQS[0].id);
  const [selectedArticle, setSelectedArticle] = useState<HelpArticle | null>(
    null
  );

  const normalizedQuery = query.trim().toLowerCase();

  const filteredArticles = useMemo(() => {
    return HELP_ARTICLES.filter((article) => {
      const matchCat =
        selectedCategory === "ALL" || article.category === selectedCategory;
      if (!matchCat) return false;
      if (!normalizedQuery) return true;
      return (
        article.title.toLowerCase().includes(normalizedQuery) ||
        article.summary.toLowerCase().includes(normalizedQuery) ||
        article.categoryLabel.toLowerCase().includes(normalizedQuery) ||
        article.steps.some((s) => s.toLowerCase().includes(normalizedQuery))
      );
    });
  }, [normalizedQuery, selectedCategory]);

  const filteredFaqs = useMemo(() => {
    return HELP_FAQS.filter((faq) => {
      const matchCat =
        selectedCategory === "ALL" || faq.category === selectedCategory;
      if (!matchCat) return false;
      if (!normalizedQuery) return true;
      return (
        faq.question.toLowerCase().includes(normalizedQuery) ||
        faq.answer.toLowerCase().includes(normalizedQuery) ||
        faq.categoryLabel.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [normalizedQuery, selectedCategory]);

  const groupedFaqs = useMemo(() => {
    const groups = new Map<
      LiveFaqItem["category"],
      { label: string; items: LiveFaqItem[] }
    >();
    for (const faq of filteredFaqs) {
      const existing = groups.get(faq.category);
      if (existing) existing.items.push(faq);
      else groups.set(faq.category, { label: faq.categoryLabel, items: [faq] });
    }
    return Array.from(groups.entries());
  }, [filteredFaqs]);

  const hasFilters = Boolean(normalizedQuery) || selectedCategory !== "ALL";
  const resetFilters = () => {
    setQuery("");
    setSelectedCategory("ALL");
  };

  return (
    <div className="space-y-12">
      <div className="space-y-4 rounded-xl border border-border bg-surface-lowest p-5 shadow-card sm:p-6">
        <div className="relative">
          <Label htmlFor="help-search" className="sr-only">
            Tìm kiếm bài viết và câu hỏi thường gặp
          </Label>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
          <Input
            id="help-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm hướng dẫn (ví dụ: Varial, USDC, hậu kiểm 72h, khiếu nại, hoàn tiền...)"
            className="h-12 pl-10 pr-11 text-sm"
            aria-label="Tìm kiếm bài viết và câu hỏi thường gặp"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
              aria-label="Xóa từ khóa tìm kiếm"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedTabs<HelpCategory>
            ariaLabel="Lọc theo chủ đề trợ giúp"
            size="sm"
            value={selectedCategory}
            onValueChange={setSelectedCategory}
            items={CATEGORY_OPTIONS.map((cat) => ({
              value: cat.id,
              label: cat.label,
            }))}
          />
          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              className="min-h-9 text-vpay-emerald"
            >
              Đặt lại bộ lọc
            </Button>
          )}
        </div>
      </div>

      {filteredArticles.length === 0 && filteredFaqs.length === 0 ? (
        <Card className="rounded-xl border-dashed p-10 text-center">
          <FileSearch className="mx-auto h-10 w-10 text-vpay-muted" />
          <h2 className="mt-3 text-lg font-bold text-vpay-ink">
            Không tìm thấy nội dung phù hợp
          </h2>
          <p className="mt-1 text-sm text-vpay-muted">
            Thử từ khóa khác như &ldquo;Varial&rdquo;, &ldquo;USDC&rdquo;,
            &ldquo;hậu kiểm&rdquo; hoặc xem tất cả chủ đề.
          </p>
          <Button variant="outline" onClick={resetFilters} className="mt-4">
            Xem tất cả hướng dẫn
          </Button>
        </Card>
      ) : (
        <>
          {filteredArticles.length > 0 && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight text-vpay-ink">
                  Hướng dẫn sử dụng theo luồng thực tế ({filteredArticles.length})
                </h2>
                <span className="text-xs text-vpay-muted">
                  Nhấn vào thẻ để xem hướng dẫn từng bước
                </span>
              </div>

              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {filteredArticles.map((article) => {
                  const needsAuthNote = article.requiresAuth && !user;
                  return (
                    <Card
                      key={article.id}
                      className="flex flex-col justify-between rounded-xl border-border bg-surface-lowest transition-all hover:border-vpay-outline hover:shadow-elevated"
                    >
                      <CardContent className="space-y-3 p-5">
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant="secondary">{article.categoryLabel}</Badge>
                          <span className="font-mono-tabular text-[11px] text-vpay-muted">
                            {article.readTime}
                          </span>
                        </div>
                        <h3 className="text-base font-bold leading-snug text-vpay-ink">
                          {article.title}
                        </h3>
                        <p className="text-xs leading-relaxed text-vpay-muted">
                          {article.summary}
                        </p>
                      </CardContent>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 px-5 py-3">
                        <button
                          type="button"
                          onClick={() => setSelectedArticle(article)}
                          className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-vpay-emerald hover:underline"
                        >
                          Đọc chi tiết ({article.steps.length} bước)
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                        <Link
                          href={article.actionHref}
                          className="inline-flex min-h-9 items-center text-xs font-semibold text-vpay-ink hover:text-vpay-emerald"
                        >
                          {needsAuthNote ? "Mở (cần đăng nhập)" : "Mở trang"}
                        </Link>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </section>
          )}

          {groupedFaqs.length > 0 && (
            <section className="space-y-6">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-vpay-ink">
                  Câu hỏi thường gặp ({filteredFaqs.length})
                </h2>
                <p className="mt-1 text-sm text-vpay-muted">
                  Giải đáp nhanh về ký quỹ USDC, ví Varial, hậu kiểm và xử lý khiếu nại
                </p>
              </div>

              <div className="space-y-6">
                {groupedFaqs.map(([catKey, group]) => (
                  <div key={catKey} className="space-y-3">
                    <div className="flex items-center gap-2">
                      <HelpCircle className="h-4 w-4 text-vpay-emerald" />
                      <h3 className="text-sm font-bold uppercase tracking-wider text-vpay-muted">
                        {group.label}
                      </h3>
                    </div>

                    <div className="space-y-2.5">
                      {group.items.map((item) => {
                        const isOpen = openFaqId === item.id;
                        const answerId = `${item.id}-answer`;
                        return (
                          <div
                            key={item.id}
                            className="rounded-xl border border-border bg-surface-lowest shadow-card"
                          >
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              aria-controls={answerId}
                              onClick={() =>
                                setOpenFaqId((prev) =>
                                  prev === item.id ? null : item.id
                                )
                              }
                              className="flex min-h-12 w-full items-center justify-between gap-4 p-4 text-left text-sm font-semibold text-vpay-ink hover:bg-surface-low/50 sm:p-5"
                            >
                              <span>{item.question}</span>
                              <ChevronDown
                                className={cn(
                                  "h-4 w-4 shrink-0 text-vpay-muted transition-transform motion-reduce:transition-none",
                                  isOpen && "rotate-180 text-vpay-ink"
                                )}
                              />
                            </button>
                            <div
                              id={answerId}
                              hidden={!isOpen}
                              className="border-t border-border/60 px-4 pb-4 pt-3 text-sm leading-relaxed text-vpay-muted sm:px-5 sm:pb-5"
                            >
                              {item.answer}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-surface-low p-5">
        <div>
          <p className="text-sm font-bold text-vpay-ink">
            Vẫn cần hỗ trợ trực tiếp cho giao dịch của bạn?
          </p>
          <p className="mt-0.5 text-xs text-vpay-muted">
            {user
              ? "Gửi yêu cầu hỗ trợ để đội ngũ vận hành VPay kiểm tra đơn của bạn."
              : "Đăng nhập tài khoản để gửi yêu cầu hỗ trợ gắn trực tiếp với mã giao dịch."}
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href={VPAY_ROUTES.APP_SUPPORT}>
            {user ? "Gửi yêu cầu hỗ trợ" : "Gửi yêu cầu hỗ trợ (cần đăng nhập)"}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
      </div>

      <Dialog
        open={Boolean(selectedArticle)}
        onOpenChange={(open) => {
          if (!open) setSelectedArticle(null);
        }}
      >
        <DialogContent className="max-w-xl">
          {selectedArticle && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2">
                  <Badge variant="emerald">{selectedArticle.categoryLabel}</Badge>
                  <span className="font-mono-tabular text-xs text-vpay-muted">
                    {selectedArticle.readTime}
                  </span>
                </div>
                <DialogTitle className="pt-2 text-xl leading-snug">
                  {selectedArticle.title}
                </DialogTitle>
                <DialogDescription>{selectedArticle.summary}</DialogDescription>
              </DialogHeader>

              <ol className="space-y-3 py-2">
                {selectedArticle.steps.map((step, index) => (
                  <li
                    key={step}
                    className="flex items-start gap-3 rounded-xl border border-border bg-surface-low p-3 text-sm text-vpay-ink"
                  >
                    <span className="font-mono-tabular flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-vpay-lime">
                      {index + 1}
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>

              {selectedArticle.techNote && (
                <TechDetails summary="Chi tiết kỹ thuật">
                  {selectedArticle.techNote}
                </TechDetails>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button
                  variant="outline"
                  onClick={() => setSelectedArticle(null)}
                >
                  Đóng
                </Button>
                <Button variant="accent" asChild>
                  <Link href={selectedArticle.actionHref}>
                    {selectedArticle.actionLabel}
                    {selectedArticle.requiresAuth && !user ? " (cần đăng nhập)" : ""}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
