import type { Metadata } from "next";
import { AccountAccessPage, type AccountAccessPageProps } from "@/components/features/auth/AccountAccessPage";

export const metadata: Metadata = { title: "Tạo tài khoản" };

export default function Page({ searchParams }: AccountAccessPageProps) {
  return <AccountAccessPage searchParams={searchParams} registering />;
}
