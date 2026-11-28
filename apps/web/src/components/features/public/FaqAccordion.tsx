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
    question: "Tiền XLM ký quỹ được giữ ở đâu? Có ai tự ý rút được không?",
    answer:
      "XLM thử nghiệm (Stellar Testnet) được chuyển thẳng vào hợp đồng thông minh Soroban Escrow khi bạn ký giao dịch fund bằng ví Varial. Không cá nhân hay máy chủ nào có thể rút tiền sai quy tắc trạng thái đã lập trình trên hợp đồng.",
  },
  {
    id: "faq-2",
    question: "Tôi đăng nhập và ký giao dịch VPay bằng cách nào?",
    answer:
      "VPay sử dụng xác thực ví Varial (Freighter) theo chuẩn SEP-53 trên mạng Stellar Testnet. Bạn không cần tạo mật khẩu hay lưu thông tin thẻ ngân hàng — chỉ cần mở tiện ích ví Varial, chọn mạng Testnet và ký thông điệp xác thực.",
  },
  {
    id: "faq-3",
    question:
      "Nếu người mua nhận hàng xong nhưng không bấm xác nhận giải ngân thì sao?",
    answer:
      "Sau khi đơn vị vận chuyển xác nhận giao hàng thành công (Delivered), đồng hồ hậu kiểm mặc định 72 giờ sẽ bắt đầu chạy. Nếu hết thời hạn hậu kiểm mà không có khiếu nại on-chain, hệ thống cho phép giải ngân (release) toàn bộ XLM cho người bán.",
  },
  {
    id: "faq-4",
    question: "VPay thu phí nền tảng bao nhiêu và khiếu nại xử lý thế nào?",
    answer:
      "Phí nền tảng VPay hiện tại là 0% (0 XLM); người ký chỉ trả phí mạng Stellar rất nhỏ (~0,00001 XLM/lệnh) trực tiếp từ ví nguồn. Khi có tranh chấp, hai bên nộp bằng chứng được băm SHA-256 để trọng tài phân xử (hoàn tiền, giải ngân hoặc chia tỷ lệ hoặc yêu cầu trả hàng).",
  },
];

export function FaqAccordion() {
  const [openId, setOpenId] = useState<string | null>(FAQ_ITEMS[0].id);

  const toggleItem = (id: string) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <div className="space-y-3">
      {FAQ_ITEMS.map((item) => {
        const isOpen = openId === item.id;
        return (
          <div
            key={item.id}
            className="rounded-xl border border-border bg-surface-lowest shadow-card transition-colors"
          >
            <button
              type="button"
              aria-expanded={isOpen}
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
            {isOpen && (
              <div className="border-t border-border/60 px-4 pb-4 pt-3 text-sm leading-relaxed text-vpay-muted sm:px-5 sm:pb-5">
                {item.answer}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
