import type { Metadata } from "next";
import "./fonts/fonts.css";
import "./globals.css";
import "./live.css";
import { TooltipProvider } from "@/components/ui/tooltip";

export const metadata: Metadata = {
  title: {
    default: "VPay — Ký quỹ XLM trên Stellar Testnet",
    template: "%s | VPay",
  },
  description:
    "Tạo giao dịch hàng hóa, ký quỹ XLM thử nghiệm bằng ví Varial và theo dõi giao hàng, hậu kiểm, phân xử trên Stellar Testnet.",
  keywords: [
    "VPay",
    "Escrow",
    "Ký quỹ",
    "Stellar",
    "Soroban",
    "XLM Testnet",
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
        <TooltipProvider delayDuration={150}>{children}</TooltipProvider>
      </body>
    </html>
  );
}
