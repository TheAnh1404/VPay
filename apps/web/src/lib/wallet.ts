import type { LiveUser } from "@/types/vpay";

export function walletForDeal(
  user: LiveUser | null | undefined,
  deal: { seller: string; buyer?: string | null } | null | undefined
): string | undefined {
  if (!user || !deal) return undefined;
  if (!user.email) return user.address ?? undefined;
  return [deal.seller, deal.buyer].find((address): address is string => Boolean(address && user.wallets?.includes(address)));
}
