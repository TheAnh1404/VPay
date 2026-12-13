"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, MailCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/services/stellar.service";
import { PASSWORD_LENGTH_HINT } from "@/lib/password";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

export function AccountEmailClient({ mode }: { mode: "verify" | "reset" }) {
  const [token, setToken] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [confirmError, setConfirmError] = useState("");
  const [emailChange, setEmailChange] = useState(false);
  const verify = mode === "verify";
  const setPasswordMode = !verify && Boolean(token);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    setToken(params.get("token"));
    setEmailChange(params.get("change") === "1");
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setError("");
    setPasswordError("");
    setConfirmError("");

    if (setPasswordMode) {
      if (password.length < 9) {
        setPasswordError(PASSWORD_LENGTH_HINT);
        return;
      }
      if (password !== confirmation) {
        setConfirmError("Hai mật khẩu chưa trùng khớp.");
        return;
      }
    }

    setBusy(true);
    try {
      if (verify) {
        await api(emailChange ? "auth/email/change/confirm" : "auth/email/verify", { token });
        setNotice(emailChange ? "Đã cập nhật email. Hãy đăng nhập lại bằng địa chỉ mới." : "Email VPay đã được xác minh.");
      } else if (setPasswordMode) {
        await api("auth/password/reset", { token, password });
        setNotice("Mật khẩu đã được cập nhật. Hãy đăng nhập lại bằng mật khẩu mới.");
      } else {
        await api("auth/password/request", { email: fields.get("email") });
        setNotice("Nếu email thuộc một tài khoản VPay, bạn sẽ nhận được liên kết đặt lại mật khẩu.");
      }
      if (token) window.history.replaceState(null, "", window.location.pathname);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  const title = verify
    ? emailChange
      ? "Xác nhận đổi email đăng nhập"
      : "Xác minh email VPay"
    : setPasswordMode
      ? "Tạo mật khẩu mới"
      : "Đặt lại mật khẩu";
  const action = verify
    ? emailChange
      ? "Xác nhận email mới"
      : "Xác minh email"
    : setPasswordMode
      ? "Lưu mật khẩu mới"
      : "Gửi liên kết đặt lại";

  return (
    <Card className="rounded-xl border-border bg-surface-lowest shadow-elevated">
      <CardHeader className="space-y-2 border-b border-border pb-5">
        <Badge variant="emerald" className="w-fit">
          <MailCheck className="h-3.5 w-3.5" />
          {verify ? "Xác thực Email" : "Khôi phục mật khẩu"}
        </Badge>
        <h1 className="text-2xl font-bold tracking-tight text-vpay-ink">
          {title}
        </h1>
        {!verify && !setPasswordMode && !notice && (
          <CardDescription>
            Nhập địa chỉ email đăng nhập VPay để nhận liên kết đặt lại mật khẩu.
          </CardDescription>
        )}
      </CardHeader>

      <CardContent className="space-y-4 pt-6">
        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {notice && (
          <Alert variant="emerald">
            <CheckCircle2 className="h-4 w-4" />
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        )}

        {!notice && token === undefined && (
          <div className="space-y-3 py-2" role="status" aria-live="polite">
            <div className="flex items-center gap-2 text-xs text-vpay-muted">
              <Loader2 className="h-4 w-4 animate-spin text-vpay-emerald" />
              <span>Đang kiểm tra liên kết xác thực…</span>
            </div>
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        )}

        {!notice && token !== undefined && (
          verify && !token ? (
            <div className="rounded-xl border border-border bg-surface-low p-4 text-sm leading-relaxed text-vpay-muted">
              Mở liên kết xác minh được gửi trong hộp thư của bạn. Bạn có thể yêu cầu gửi lại từ mục Cài đặt tài khoản sau khi đăng nhập.
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4" noValidate>
              {!verify && (
                setPasswordMode ? (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="new-password">Mật khẩu mới</Label>
                      <div className="relative">
                        <Input
                          id="new-password"
                          name="password"
                          type={showPassword ? "text" : "password"}
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (passwordError) setPasswordError("");
                          }}
                          aria-invalid={Boolean(passwordError)}
                          aria-describedby={passwordError ? "new-password-error new-password-hint" : "new-password-hint"}
                          className={cn("pr-11", passwordError && "border-vpay-danger")}
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
                          aria-label={showPassword ? "Ẩn mật khẩu mới" : "Hiện mật khẩu mới"}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      <p id="new-password-hint" className="text-xs text-vpay-muted">
                        {PASSWORD_LENGTH_HINT}
                      </p>
                      {passwordError && (
                        <p id="new-password-error" role="alert" className="text-xs font-medium text-vpay-danger">
                          {passwordError}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="confirm-password">Nhập lại mật khẩu</Label>
                      <div className="relative">
                        <Input
                          id="confirm-password"
                          name="confirmation"
                          type={showConfirm ? "text" : "password"}
                          autoComplete="new-password"
                          value={confirmation}
                          onChange={(e) => {
                            setConfirmation(e.target.value);
                            if (confirmError) setConfirmError("");
                          }}
                          aria-invalid={Boolean(confirmError)}
                          aria-describedby={confirmError ? "confirm-password-error" : undefined}
                          className={cn("pr-11", confirmError && "border-vpay-danger")}
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirm((v) => !v)}
                          className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
                          aria-label={showConfirm ? "Ẩn mật khẩu nhập lại" : "Hiện mật khẩu nhập lại"}
                        >
                          {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      {confirmError && (
                        <p id="confirm-password-error" role="alert" className="text-xs font-medium text-vpay-danger">
                          {confirmError}
                        </p>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="reset-email">Email</Label>
                    <Input
                      id="reset-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="ban@example.com"
                      maxLength={254}
                      required
                    />
                  </div>
                )
              )}
              <Button type="submit" variant="accent" size="lg" disabled={busy} className="w-full">
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang xử lý…
                  </>
                ) : (
                  action
                )}
              </Button>
            </form>
          )
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-sm">
          {setPasswordMode && error && (
            <Link
              className="font-semibold text-vpay-emerald underline underline-offset-4"
              href={VPAY_ROUTES.RESET_PASSWORD}
              onClick={() => {
                window.history.replaceState(null, "", window.location.pathname);
                setToken(null);
                setError("");
              }}
            >
              Yêu cầu liên kết mới
            </Link>
          )}
          <Link
            className="font-medium text-vpay-muted underline underline-offset-4 hover:text-vpay-ink"
            href={verify && !emailChange ? VPAY_ROUTES.APP_SETTINGS : VPAY_ROUTES.LOGIN}
          >
            {verify && !emailChange ? "Về cài đặt tài khoản" : "Về trang đăng nhập"}
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
