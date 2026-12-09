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
    question: "Tiền ký quỹ Circle USDC được giữ ở đâu? Có ai tự ý rút được không?",
    answer:
      "Circle USDC (cũng như XLM trên các hợp đồng cũ) được chuyển thẳng vào hợp đồng thông minh Soroban Escrow trên Stellar Testnet khi bạn ký lệnh nạp ký quỹ bằng ví Varial. Các giao dịch niêm yết theo VND sẽ khóa tỷ giá quy đổi sang USDC có thời hạn minh bạch trước khi ký. Không cá nhân hay máy chủ nào có thể rút tiền sai quy tắc trạng thái của hợp đồng.",
  },
  {
    id: "faq-2",
    question: "Tôi đăng nhập và ký giao dịch VPay bằng cách nào?",
    answer:
      "VPay hỗ trợ cả đăng nhập bằng tài khoản Email/mật khẩu (liên kết linh hoạt nhiều ví Varial theo từng giao dịch) lẫn đăng nhập trực tiếp bằng ví Varial (Freighter) theo chuẩn SEP-53 trên mạng Stellar Testnet. Khi thực hiện thao tác on-chain như nạp ký quỹ, bật trustline USDC hay giải ngân, bạn ký trực tiếp trên ví Varial đã chọn.",
  },
  {
    id: "faq-3",
    question:
      "Nếu người mua nhận hàng xong nhưng không bấm xác nhận giải ngân thì sao?",
    answer:
      "Sau khi đơn vị vận chuyển xác nhận giao hàng thành công (Delivered), đồng hồ hậu kiểm mặc định 72 giờ sẽ bắt đầu chạy. Nếu hết thời hạn hậu kiểm mà không có khiếu nại on-chain, hệ thống cho phép giải ngân (release) toàn bộ số Circle USDC (hoặc XLM đối với hợp đồng cũ) cho người bán.",
  },
  {
    id: "faq-4",
    question: "VPay thu phí nền tảng bao nhiêu và khiếu nại xử lý thế nào?",
    answer:
      "Phí nền tảng VPay hiện tại là 0% (0 USDC / 0 XLM); người ký chỉ cần một lượng nhỏ XLM khả dụng trong ví nguồn để trả phí mạng Stellar (~0,00001 XLM/lệnh) và dự trữ tối thiểu 0,5 XLM khi bật trustline USDC Circle. Khi có tranh chấp, hai bên nộp bằng chứng được băm SHA-256 để trọng tài phân xử (hoàn tiền, giải ngân, chia tỷ lệ hoặc yêu cầu trả hàng).",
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
        return (
          <div
            key={item.id}
            className="rounded-xl border border-border bg-surface-lowest shadow-card transition-colors"
          >
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={`${item.id}-answer`}
              onClick={() => toggleItem(item.id)}
              className="flex w-full items-center justify-between gap-4 p-4 text-left text-sm font-semibold text-vpay-ink sm:p-5 sm:text-base"
            >
              <span>{item.question}</span>
              <ChevronDown
                className={cn(
                  "h-5 w-5 shrink-0 text-vpay-muted transition-transform duration-200",
                  isOpen && "rotate-180 text-vpay-ink"
                )}
              />
            </button>
            <div id={`${item.id}-answer`} hidden={!isOpen} className="border-t border-border/60 px-4 pb-4 pt-3 text-sm leading-relaxed text-vpay-muted sm:px-5 sm:pb-5">
              {item.answer}
            </div>
          </div>
        );
      })}
    </div>
  );
}
