import { PublicFrame } from "@/components/live/public";
import { BuyerJoinClient } from "@/components/features/checkout/BuyerJoinClient";

export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <PublicFrame>
      <BuyerJoinClient key={token} token={token} />
    </PublicFrame>
  );
}
