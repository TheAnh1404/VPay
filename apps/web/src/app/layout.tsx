import type { Metadata } from "next";
import "./fonts/fonts.css";
import "./globals.css";
import "./live.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ToastProvider } from "@/components/ui/toast";

export const metadata: Metadata = {
  title: {
    default: "VPay — Ký quỹ USDC & VND trên Stellar",
    template: "%s | VPay",
  },
  description:
    "Tạo giao dịch hàng hóa, định giá VND hoặc USDC, ký quỹ an toàn bằng ví Varial trên Stellar Soroban.",
  keywords: [
    "VPay",
    "Escrow",
    "Ký quỹ",
    "Stellar",
    "Soroban",
    "USDC",
    "VND",
    "Varial",
    "Web3 Việt Nam",
    "Trọng tài tranh chấp",
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body className="min-h-screen bg-surface font-sans text-vpay-ink antialiased selection:bg-vpay-lime selection:text-vpay-lime-ink">
        <ToastProvider>
          <TooltipProvider delayDuration={150}>{children}</TooltipProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
