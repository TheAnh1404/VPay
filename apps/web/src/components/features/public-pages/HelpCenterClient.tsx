"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  Clock,
  FileSearch,
  Gavel,
  HelpCircle,
  Search,
  ShieldCheck,
  Terminal,
  WalletCards,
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
  actionLabel: string;
  actionHref: string;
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
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "ALL", label: "Tất cả chủ đề", icon: BookOpen },
  { id: "AUTH", label: "Ví Varial SEP-53", icon: WalletCards },
  { id: "ESCROW", label: "Ký quỹ XLM", icon: ShieldCheck },
  { id: "INSPECTION", label: "Hậu kiểm 72h", icon: Clock },
  { id: "DISPUTE", label: "Khiếu nại & Trả hàng", icon: Gavel },
  { id: "STELLAR", label: "Đối soát Stellar", icon: Terminal },
];

const HELP_ARTICLES: HelpArticle[] = [
  {
    id: "art-varial",
    category: "AUTH",
    categoryLabel: "Ví Varial SEP-53",
    title: "Cách kết nối ví Varial (Freighter) trên Stellar Testnet",
    readTime: "2 phút đọc",
    summary:
      "Hướng dẫn bật mạng Testnet, cấp quyền đọc địa chỉ và ký thông điệp SEP-53 không tốn phí gas.",
    steps: [
      "Cài đặt hoặc mở khóa tiện ích mở rộng Varial (Freighter) trên trình duyệt.",
      "Chuyển mạng trong ví sang Stellar Testnet (Test SDF Network ; September 2015).",
      "Mở trang Đăng nhập VPay, bấm Kết nối Varial và ký thông điệp SEP-53 để tạo phiên an toàn.",
      "Nếu đổi máy hoặc hết hạn 24h, chỉ cần ký lại bằng đúng địa chỉ ví cũ.",
    ],
    actionLabel: "Mở trang Đăng nhập Varial",
    actionHref: VPAY_ROUTES.LOGIN,
  },
  {
    id: "art-join-fund",
    category: "ESCROW",
    categoryLabel: "Ký quỹ XLM",
    title: "Hướng dẫn Người mua xem lời mời, giữ chỗ và ký nạp XLM",
    readTime: "3 phút đọc",
    summary:
      "Quy trình từ lúc nhận link mời 64 ký tự tới khi XLM được khóa an toàn trên hợp đồng Soroban.",
    steps: [
      "Dán mã mời hoặc đường dẫn tại /join để xem thông số sản phẩm, số lượng XLM và các mốc thời gian.",
      "Kết nối ví Varial để xem đầy đủ điều khoản chi tiết và kiểm tra hàm băm phiên bản.",
      "Đánh dấu đồng ý và bấm Chấp nhận để giữ chỗ (Reserved).",
      "Tại màn hình Thanh toán /checkout/[id], bấm Ký nạp XLM bằng Varial và chờ xác nhận on-chain.",
    ],
    actionLabel: "Nhập mã mời ngay",
    actionHref: VPAY_ROUTES.JOIN_ROOT,
  },
  {
    id: "art-unbox",
    category: "INSPECTION",
    categoryLabel: "Hậu kiểm 72h",
    title: "Quy trình giao nhận và đồng hồ hậu kiểm mặc định 72 giờ",
    readTime: "4 phút đọc",
    summary:
      "Cách theo dõi vận đơn mô phỏng và quyền xác nhận giải ngân hoặc khiếu nại trong hạn hậu kiểm.",
    steps: [
      "Sau khi hợp đồng ở trạng thái Funded, người bán khai mã vận đơn outbound.",
      "Khi trạng thái vận chuyển cập nhật Delivered, giao dịch chuyển sang Inspecting.",
      "Người mua kiểm tra hàng trong thời hạn hậu kiểm (mặc định 72 giờ theo Policy).",
      "Nếu đạt yêu cầu, ký release để giải ngân XLM; nếu lỗi hoặc sai mô tả, ký dispute trước khi hết hạn.",
    ],
    actionLabel: "Xem danh sách Giao dịch",
    actionHref: VPAY_ROUTES.APP_TRANSACTIONS(),
  },
  {
    id: "art-dispute",
    category: "DISPUTE",
    categoryLabel: "Khiếu nại & Trả hàng",
    title: "Nộp bằng chứng SHA-256, phản hồi tranh chấp và trả hàng hoàn tiền",
    readTime: "4 phút đọc",
    summary:
      "Cách tải ảnh/video/PDF băm SHA-256 và theo dõi phán quyết trọng tài trên Soroban.",
    steps: [
      "Mở khiếu nại on-chain trước hạn deadline để đóng băng giải ngân.",
      "Tải lên tệp PNG, JPEG, PDF hoặc WebM (tối đa 5 MiB/tệp) — hệ thống tự kiểm tra và tính SHA-256.",
      "Trao đổi trong luồng ghi chú tranh chấp để trọng tài viên rà soát.",
      "Nếu trọng tài quyết định ReturnRequired, người mua gửi vận đơn trả hàng để hoàn tất quyết toán.",
    ],
    actionLabel: "Mở mục Khiếu nại",
    actionHref: VPAY_ROUTES.APP_DISPUTES,
  },
  {
    id: "art-stellar",
    category: "STELLAR",
    categoryLabel: "Đối soát Stellar",
    title: "Xử lý giao dịch đang chờ xác nhận bằng Đối soát Stellar",
    readTime: "2 phút đọc",
    summary:
      "Phải làm gì khi giao dịch ở trạng thái Processing hoặc vừa ký xong nhưng trình duyệt mất kết nối.",
    steps: [
      "Mở chi tiết giao dịch trong Bảng điều khiển hoặc trang /checkout/[id].",
      "Theo dõi mã hash giao dịch đã ký trước khi cân nhắc ký lại.",
      "Bấm Đối soát Stellar (reconcile) để máy chủ kiểm tra trạng thái thực tế trên hợp đồng Soroban.",
      "Kiểm tra biên nhận ledger và liên kết Stellar Explorer trong mục Ví & biên nhận.",
    ],
    actionLabel: "Mở Ví & Biên nhận",
    actionHref: VPAY_ROUTES.APP_FINANCE,
  },
  {
    id: "art-recovery",
    category: "AUTH",
    categoryLabel: "Ví Varial SEP-53",
    title: "Khôi phục quyền truy cập khi đổi thiết bị hoặc mất phiên",
    readTime: "2 phút đọc",
    summary:
      "VPay không lưu seed phrase hay mật khẩu. Khôi phục ví trong Varial và ký lại để mở toàn bộ đơn hàng.",
    steps: [
      "Khôi phục địa chỉ ví Stellar của bạn ngay trong ứng dụng/tiện ích Varial.",
      "Đảm bảo ví đang chọn mạng Stellar Testnet.",
      "Truy cập /recovery hoặc /login và ký thông điệp SEP-53 bằng đúng địa chỉ ví đó.",
    ],
    actionLabel: "Mở trang Khôi phục ví",
    actionHref: VPAY_ROUTES.RECOVERY,
  },
];

const HELP_FAQS: LiveFaqItem[] = [
  {
    id: "hfaq-1",
    category: "AUTH",
    categoryLabel: "Ví Varial SEP-53",
    question: "Tại sao VPay yêu cầu mạng Test SDF Network ; September 2015?",
    answer:
      "Phiên bản hiện tại chạy trên Stellar Testnet sử dụng XLM thử nghiệm để bảo đảm an toàn khi trải nghiệm và kiểm thử quy trình ký quỹ Soroban.",
  },
  {
    id: "hfaq-2",
    category: "ESCROW",
    categoryLabel: "Ký quỹ XLM",
    question: "Nếu người mua chấp nhận giữ chỗ (Reserved) nhưng chưa ký nạp XLM thì sao?",
    answer:
      "Chỗ giữ chỉ có hiệu lực trong thời hạn reserve (mặc định 15 phút). Nếu hết hạn hoặc người mua rời giao dịch, đơn tự động quay lại AwaitingBuyer.",
  },
  {
    id: "hfaq-3",
    category: "INSPECTION",
    categoryLabel: "Hậu kiểm 72h",
    question: "Tôi có thể hủy giao dịch sau khi đã nạp XLM không?",
    answer:
      "Khi đơn đang ở trạng thái Funded và người bán chưa bàn giao hàng cho đơn vị vận chuyển, người mua có thể ký request_cancel để kích hoạt hoàn tiền 100%.",
  },
  {
    id: "hfaq-4",
    category: "DISPUTE",
    categoryLabel: "Khiếu nại & Trả hàng",
    question: "Định dạng bằng chứng nào được chấp nhận khi có tranh chấp?",
    answer:
      "Hệ thống chấp nhận PNG, JPEG, PDF và WebM với dung lượng tối đa 5 MiB/tệp, được kiểm tra magic bytes và lưu kèm mã băm SHA-256.",
  },
  {
    id: "hfaq-5",
    category: "STELLAR",
    categoryLabel: "Đối soát Stellar",
    question: "Làm sao biết chắc XLM đã vào đúng hợp đồng thông minh?",
    answer:
      "Mỗi giao dịch thành công đều ghi nhận Intent Hash và Ledger Receipt. Bạn có thể bấm trực tiếp vào badge Stellar Tx để mở giao dịch trên Stellar Expert Testnet.",
  },
];

export function HelpCenterClient() {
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
      <div className="rounded-2xl border border-border bg-surface-lowest p-5 shadow-card sm:p-6">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm hướng dẫn (ví dụ: Varial, XLM, hậu kiểm 72h, SHA-256, đối soát...)"
            className="h-12 pl-10 pr-10 text-sm"
            aria-label="Tìm kiếm bài viết và câu hỏi thường gặp"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
              aria-label="Xóa từ khóa tìm kiếm"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {CATEGORY_OPTIONS.map((cat) => {
            const Icon = cat.icon;
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                  active
                    ? "border-primary bg-primary text-white"
                    : "border-border bg-surface-low text-vpay-ink hover:bg-surface-container"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {cat.label}
              </button>
            );
          })}
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto text-xs font-semibold text-vpay-emerald hover:underline"
            >
              Đặt lại bộ lọc
            </button>
          )}
        </div>
      </div>

      {filteredArticles.length === 0 && filteredFaqs.length === 0 ? (
        <Card className="rounded-2xl border-dashed p-10 text-center">
          <FileSearch className="mx-auto h-10 w-10 text-vpay-muted" />
          <h3 className="mt-3 text-lg font-bold text-vpay-ink">
            Không tìm thấy nội dung phù hợp
          </h3>
          <p className="mt-1 text-sm text-vpay-muted">
            Thử từ khóa khác như &ldquo;Varial&rdquo;, &ldquo;XLM&rdquo;,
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
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight text-vpay-ink">
                  Hướng dẫn sử dụng theo luồng thực tế ({filteredArticles.length})
                </h2>
                <span className="text-xs text-vpay-muted">
                  Nhấn vào thẻ để xem hướng dẫn từng bước
                </span>
              </div>

              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {filteredArticles.map((article) => (
                  <Card
                    key={article.id}
                    className="flex flex-col justify-between rounded-2xl border-border bg-surface-lowest transition-all hover:border-vpay-outline hover:shadow-elevated"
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
                    <div className="flex items-center justify-between border-t border-border/70 px-5 py-3.5">
                      <button
                        type="button"
                        onClick={() => setSelectedArticle(article)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-vpay-emerald hover:underline"
                      >
                        Đọc chi tiết ({article.steps.length} bước)
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <Link
                        href={article.actionHref}
                        className="text-xs font-semibold text-vpay-ink hover:text-vpay-emerald"
                      >
                        Mở trang
                      </Link>
                    </div>
                  </Card>
                ))}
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
                  Giải đáp nhanh về ký quỹ XLM, ví Varial và đối soát Soroban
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
                        return (
                          <div
                            key={item.id}
                            className="rounded-xl border border-border bg-surface-lowest shadow-card"
                          >
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={() =>
                                setOpenFaqId((prev) =>
                                  prev === item.id ? null : item.id
                                )
                              }
                              className="flex w-full items-center justify-between gap-4 p-4 text-left text-sm font-semibold text-vpay-ink sm:p-5"
                            >
                              <span>{item.question}</span>
                              <ChevronDown
                                className={cn(
                                  "h-4 w-4 shrink-0 text-vpay-muted transition-transform",
                                  isOpen && "rotate-180 text-vpay-ink"
                                )}
                              />
                            </button>
                            {isOpen && (
                              <div className="border-t border-border/60 px-4 pb-4 pt-3 text-sm leading-relaxed text-vpay-muted sm:px-5 sm:pb-5">
                                {item.answer}
                              </div>
                            )}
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

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="outline"
                  onClick={() => setSelectedArticle(null)}
                >
                  Đóng
                </Button>
                <Button variant="accent" asChild>
                  <Link href={selectedArticle.actionHref}>
                    {selectedArticle.actionLabel}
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
