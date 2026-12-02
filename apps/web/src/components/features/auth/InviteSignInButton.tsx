"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authHref, VPAY_ROUTES } from "@/lib/routes";

export function InviteSignInButton({ next }: { next: string }) {
  return (
    <Button variant="accent" size="lg" className="w-full" asChild>
      <Link href={authHref(VPAY_ROUTES.LOGIN, next)}>
        Đăng nhập để tham gia
        <ArrowRight className="h-4 w-4" />
      </Link>
    </Button>
  );
}
