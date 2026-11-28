import { PublicFrame } from "@/components/live/public";
import { BuyerAgreementClient } from "@/components/features/transactions/BuyerAgreementClient";

export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <PublicFrame>
      <BuyerAgreementClient key={token} token={token} />
    </PublicFrame>
  );
}
