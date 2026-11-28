import { redirect } from "next/navigation";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ tx?: string | string[] }>;
}) {
  const { tx } = await searchParams;
  redirect(
    typeof tx === "string" && tx
      ? "/checkout/" + encodeURIComponent(tx)
      : "/app/transactions"
  );
}
