import { Suspense } from "react";
import { AuthSplitShell } from "@/components/features/auth/AuthSplitShell";
import { LoginClient } from "@/components/features/auth/LoginClient";

export default function Page() {
  return (
    <AuthSplitShell>
      <Suspense fallback={null}>
        <LoginClient registering />
      </Suspense>
    </AuthSplitShell>
  );
}
