import { redirect } from "next/navigation";
import { VPAY_ROUTES } from "@/lib/routes";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const [{ id }, { token }] = await Promise.all([params, searchParams]);
  const base = VPAY_ROUTES.APP_TX_INVITE(id);
  const destination = token
    ? `${base}?${new URLSearchParams({ token }).toString()}`
    : base;
  redirect(destination);
}
