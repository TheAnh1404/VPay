"use client";

import React, { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: "faq-1",
    question: "Khoản bảo chứng được giữ ở đâu? Có ai tự ý mở khóa được không?",
    answer:
      "Khoản bảo chứng được niêm phong trực tiếp trong hợp đồng bảo vệ trung lập ngay khi người mua xác nhận. Không một cá nhân hay bên trung gian nào có thể tự ý mở khóa sai với điều khoản hai bên đã thống nhất.",
  },
  {
    id: "faq-2",
    question: "Tôi tham gia giao dịch từ người bán bằng cách nào?",
    answer:
      "Người bán sẽ gửi cho bạn một mã mời 64 ký tự hoặc đường dẫn /join/.... Bạn chỉ cần dán vào ô nhập mã ngay đầu trang, đăng nhập bằng Email hoặc ví Varial để xem toàn bộ điều khoản, cam kết sản phẩm và xác nhận tham gia.",
  },
  {
    id: "faq-3",
    question:
      "Nếu người mua nhận hàng xong nhưng quên bấm xác nhận hoàn tất thì sao?",
    answer:
      "Sau khi đơn vị vận chuyển xác nhận giao hàng thành công, cửa sổ hậu kiểm mặc định 72 giờ sẽ tự động đếm ngược. Nếu hết thời hạn hậu kiểm mà không có khiếu nại nào được mở, giao dịch tự động đủ điều kiện hoàn tất cho người bán.",
  },
  {
    id: "faq-4",
    question: "Khi phát sinh vấn đề hoặc hàng không đúng cam kết thì xử lý thế nào?",
    answer:
      "Trong thời hạn hậu kiểm, người mua có thể mở khiếu nại ngay trên giao dịch để đóng băng trạng thái bảo chứng. Hai bên gửi ảnh/video bằng chứng toàn vẹn để thương lượng trực tiếp, hoặc nhờ Hội đồng Cộng đồng (9 thành viên) và Trọng tài viên phân xử công bằng.",
  },
];

export function FaqAccordion({ items = FAQ_ITEMS }: { items?: FaqItem[] }) {
  const [openId, setOpenId] = useState<string | null>(items[0]?.id ?? null);

  const toggleItem = (id: string) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const isOpen = openId === item.id;
        const panelId = `${item.id}-answer`;
        return (
          <div
            key={item.id}
            className="rounded-xl border border-border bg-surface-lowest shadow-card transition-colors"
          >
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => toggleItem(item.id)}
              className="flex min-h-12 w-full items-center justify-between gap-4 p-4 text-left text-sm font-semibold text-vpay-ink transition-colors hover:bg-surface-low/50 sm:p-5 sm:text-base"
            >
              <span>{item.question}</span>
              <ChevronDown
                className={cn(
                  "h-5 w-5 shrink-0 text-vpay-muted transition-transform duration-200 motion-reduce:transition-none",
                  isOpen && "rotate-180 text-vpay-ink"
                )}
              />
            </button>
            <div
              id={panelId}
              hidden={!isOpen}
              className="border-t border-border/60 px-4 pb-4 pt-3 text-sm leading-relaxed text-vpay-muted sm:px-5 sm:pb-5"
            >
              {item.answer}
            </div>
          </div>
        );
      })}
    </div>
  );
}
