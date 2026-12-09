import type { Metadata } from "next";
import { LandingPage } from "@/components/features/landing/LandingPage";

export const metadata: Metadata = {
  title: { absolute: "VPay — Ký quỹ trước. Giải ngân đúng điều kiện." },
  description: "Theo dõi một giao dịch ký quỹ VPay từ lúc chốt điều khoản đến giao hàng và giải ngân trên Stellar Testnet.",
};

export default function Page() {
  return <LandingPage />;
}
