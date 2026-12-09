"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowRight, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePublicIdentity } from "@/components/live/session";
import { PASSWORD_LENGTH_HINT, PASSWORD_MIN_LENGTH_PATTERN } from "@/lib/password";
import { authDestination, authHref, VPAY_ROUTES } from "@/lib/routes";
import { api } from "@/services/stellar.service";

export function LoginClient({ registering = false }: { registering?: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = authDestination(params.get("next"));
  const { identity, error: sessionError, load } = usePublicIdentity();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (identity) router.replace(next);
  }, [identity, next, router]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (registering && password !== form.get("confirmation")) {
      setError("Mật khẩu nhập lại chưa khớp.");
      return;
    }
    void run(async () => {
      await api(registering ? "auth/register" : "auth/login", {
        email: form.get("email"),
        password,
        ...(registering ? { name: form.get("name"), acceptPolicy: form.get("policy") === "on" } : {}),
      });
      if (!(await load())) throw new Error("Chưa tải được phiên. Vui lòng thử lại.");
    });
  }

  const switching = identity || (identity === undefined && !sessionError);

  return (
    <Card className="rounded-2xl border-border bg-surface-lowest shadow-elevated">
      <CardContent className="space-y-6 p-6 sm:p-8">
        <div className="space-y-2">
          <h2 className="text-2xl font-bold tracking-tight text-vpay-ink">
            {registering ? "Tạo tài khoản VPay" : "Đăng nhập VPay"}
          </h2>
          <p className="text-sm leading-relaxed text-vpay-muted">
            {registering
              ? "Dùng một tài khoản để tham gia lời mời mua hàng và tạo giao dịch bán hàng."
              : "Đăng nhập để tiếp tục giao dịch hoặc xem đơn mua và đơn bán của bạn."}
          </p>
        </div>

        {(error || sessionError) && (
          <Alert variant="destructive" role="alert">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error || sessionError}</AlertDescription>
          </Alert>
        )}

        {switching ? (
          <p className="flex items-center gap-2 text-sm text-vpay-muted" role="status">
            <Loader2 className="h-4 w-4 animate-spin" />
            {identity ? "Đang mở VPay…" : "Đang kiểm tra phiên đăng nhập…"}
          </p>
        ) : (
          <>
            <form className="space-y-4" onSubmit={submit}>
              {registering && (
                <div className="space-y-1.5">
                  <Label htmlFor="auth-name">Tên hiển thị</Label>
                  <Input id="auth-name" name="name" autoComplete="name" maxLength={80} required />
                  <p className="text-xs text-vpay-muted">Tên này xuất hiện trên lời mời bạn gửi khi bán hàng.</p>
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="auth-email">Email</Label>
                <Input id="auth-email" name="email" type="email" autoComplete="username" maxLength={254} required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="auth-password">Mật khẩu</Label>
                <Input
                  id="auth-password"
                  name="password"
                  type="password"
                  autoComplete={registering ? "new-password" : "current-password"}
                  pattern={registering ? PASSWORD_MIN_LENGTH_PATTERN : undefined}
                  title={registering ? PASSWORD_LENGTH_HINT : undefined}
                  aria-describedby={registering ? "password-hint" : undefined}
                  required
                />
                {registering && <p id="password-hint" className="text-xs text-vpay-muted">{PASSWORD_LENGTH_HINT}</p>}
              </div>
              {registering && (
                <div className="space-y-1.5">
                  <Label htmlFor="auth-confirmation">Nhập lại mật khẩu</Label>
                  <Input id="auth-confirmation" name="confirmation" type="password" autoComplete="new-password" required />
                </div>
              )}
              {registering && (
                <div className="flex items-start gap-2 text-sm">
                  <input id="auth-policy" name="policy" type="checkbox" required className="mt-1" />
                  <Label htmlFor="auth-policy">
                    Tôi đồng ý với{" "}
                    <Link href={VPAY_ROUTES.POLICIES} target="_blank" className="underline">
                      điều khoản sử dụng VPay Testnet
                    </Link>.
                  </Label>
                </div>
              )}
              <Button type="submit" variant="accent" size="lg" className="w-full" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {registering ? "Tạo tài khoản" : "Đăng nhập"}
                {!busy && <ArrowRight className="h-4 w-4" />}
              </Button>
            </form>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-sm">
          <span className="text-vpay-muted">{registering ? "Bạn đã có tài khoản?" : "Bạn mới dùng VPay?"}</span>
          <Link
            href={authHref(registering ? VPAY_ROUTES.LOGIN : VPAY_ROUTES.REGISTER, next)}
            className="font-semibold text-vpay-emerald hover:underline"
          >
            {registering ? "Đăng nhập" : "Tạo tài khoản"}
          </Link>
        </div>
        {!registering && (
          <div className="flex flex-wrap justify-between gap-2 text-xs">
            <Link href={VPAY_ROUTES.RESET_PASSWORD} className="font-semibold text-vpay-emerald-deep hover:underline">
              Quên mật khẩu
            </Link>
            <Link href={authHref(VPAY_ROUTES.RECOVERY, next)} className="text-vpay-muted hover:underline">
              Truy cập tài khoản ví cũ
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
