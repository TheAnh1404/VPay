import { redirect } from "next/navigation";
import { TestnetHelperClient } from "@/components/features/public-pages/TestnetHelperClient";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string | string[] }>;
}) {
  const { invite } = await searchParams;
  if (typeof invite === "string" && invite) {
    redirect("/join/" + encodeURIComponent(invite));
  }
  return <TestnetHelperClient />;
}
