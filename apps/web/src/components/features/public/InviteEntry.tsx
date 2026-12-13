"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Ticket } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { inviteToken } from "@/components/live/model";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

export function InviteEntry({
  title = "Bạn đã có mã mời hoặc liên kết giao dịch?",
  subtitle = "Dán mã 64 ký tự hoặc đường dẫn /join/... do người bán gửi để xem điều khoản và giữ chỗ.",
  compact = false,
  inputId = "invite-code",
  className,
}: {
  title?: string;
  subtitle?: string;
  compact?: boolean;
  inputId?: string;
  className?: string;
}) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [err, setErr] = useState("");
  const errorId = `${inputId}-error`;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      const token = inviteToken(value);
      router.push(VPAY_ROUTES.JOIN_INVITE(token));
    } catch (ex) {
      setErr(
        ex instanceof Error && ex.message
          ? ex.message
          : "Mã mời hoặc liên kết không hợp lệ. Vui lòng kiểm tra lại."
      );
    }
  };

  return (
    <Card
      className={cn(
        "rounded-xl border-border bg-surface-lowest shadow-card",
        className
      )}
    >
      <CardContent className={cn(compact ? "p-4" : "p-5 sm:p-6")}>
        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-vpay-emerald/10 text-vpay-emerald">
              <Ticket className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <label
                htmlFor={inputId}
                className="block text-sm font-bold text-vpay-ink"
              >
                {title}
              </label>
              {subtitle && (
                <p className="mt-0.5 text-xs leading-relaxed text-vpay-muted">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              required
              id={inputId}
              name="invite"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (err) setErr("");
              }}
              placeholder="Dán mã mời 64 ký tự hoặc link /join/..."
              autoComplete="off"
              aria-invalid={Boolean(err)}
              aria-describedby={err ? errorId : undefined}
              className={cn(
                "font-mono-tabular h-11 flex-1 text-sm",
                err && "border-vpay-danger focus-visible:ring-vpay-danger"
              )}
            />
            <Button type="submit" variant="accent" size="lg" className="h-11 shrink-0">
              Xem giao dịch
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>

          {err && (
            <Alert variant="destructive" className="py-2.5">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription id={errorId} className="text-xs">
                {err}
              </AlertDescription>
            </Alert>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
