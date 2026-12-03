import { AccountEmailClient } from "@/components/features/auth/AccountEmailClient";
import { AuthSplitShell } from "@/components/features/auth/AuthSplitShell";

export default function Page() {
  return (
    <AuthSplitShell>
      <AccountEmailClient mode="verify" />
    </AuthSplitShell>
  );
}
