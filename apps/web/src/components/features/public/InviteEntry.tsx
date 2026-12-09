"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Ticket } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { inviteToken } from "@/components/live/model";
import { VPAY_ROUTES } from "@/lib/routes";

export function InviteEntry({
  title = "Bạn đã có mã mời hoặc liên kết giao dịch?",
  subtitle = "Dán mã 64 ký tự hoặc đường dẫn /join/... do người bán gửi để xem điều khoản và giữ chỗ.",
}: {
  title?: string;
  subtitle?: string;
}) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [err, setErr] = useState("");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      const token = inviteToken(value);
      router.push(VPAY_ROUTES.JOIN_INVITE(token));
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Mã mời không hợp lệ");
    }
  };

  return (
    <Card className="rounded-2xl border-border bg-surface-lowest shadow-card">
      <CardContent className="p-5 sm:p-6">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-vpay-emerald/10 text-vpay-emerald">
              <Ticket className="h-5 w-5" />
            </div>
            <div>
              <label
                htmlFor="invite-code"
                className="block text-sm font-bold text-vpay-ink sm:text-base"
              >
                {title}
              </label>
              <p className="mt-0.5 text-xs text-vpay-muted">{subtitle}</p>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Input
              required
              id="invite-code"
              name="invite"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (err) setErr("");
              }}
              placeholder="Dán mã mời hoặc liên kết"
              autoComplete="off"
              aria-invalid={Boolean(err)}
              aria-describedby={err ? "invite-error" : undefined}
              className="font-mono-tabular h-11 flex-1"
            />
            <Button type="submit" variant="accent" size="lg" className="h-11">
              Xem giao dịch
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>

          {err && (
            <Alert variant="destructive">
              <AlertDescription id="invite-error" className="text-xs">{err}</AlertDescription>
            </Alert>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
