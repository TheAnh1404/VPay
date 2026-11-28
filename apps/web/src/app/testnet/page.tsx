import { redirect } from "next/navigation";

export default async function Page({ searchParams }: { searchParams: Promise<{ invite?: string | string[] }> }) {
  const { invite } = await searchParams;
  redirect(typeof invite === "string" && invite ? "/join/" + encodeURIComponent(invite) : "/app/dashboard");
}
