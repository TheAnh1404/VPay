"use client";

import Link from "next/link";
import { ArrowRight, Loader2, WalletCards } from "lucide-react";
import { useSession } from "@/components/live/session";
import { Feedback, useTask } from "@/components/live/ui";
import { Button } from "@/components/ui/button";
import { authHref, VPAY_ROUTES } from "@/lib/routes";

export function InviteSignInButton({ next }: { next: string }) {
  const session = useSession();
  const task = useTask();

  if (!session.identity) {
    return (
      <Button variant="accent" size="lg" className="w-full" asChild>
        <Link href={authHref(VPAY_ROUTES.LOGIN, next)}>
          Đăng nhập để tham gia
          <ArrowRight className="h-4 w-4" />
        </Link>
      </Button>
    );
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant="accent" size="lg" className="w-full" disabled={task.busy} onClick={() => task.run(async () => {
        await session.connect();
      })}>
        {task.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <WalletCards className="h-4 w-4" />}
        {task.busy ? "Đang liên kết ví…" : "Liên kết ví để tham gia"}
      </Button>
      <Feedback task={task} />
    </div>
  );
}
