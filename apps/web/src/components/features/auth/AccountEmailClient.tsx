"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/services/stellar.service";
import { PASSWORD_LENGTH_HINT, PASSWORD_MIN_LENGTH_PATTERN } from "@/lib/password";
import { VPAY_ROUTES } from "@/lib/routes";

export function AccountEmailClient({ mode }: { mode: "verify" | "reset" }) {
  const [token, setToken] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [emailChange, setEmailChange] = useState(false);
  const verify = mode === "verify";
  const setPassword = !verify && Boolean(token);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    setToken(params.get("token"));
    setEmailChange(params.get("change") === "1");
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      if (verify) {
        await api(emailChange ? "auth/email/change/confirm" : "auth/email/verify", { token });
        setNotice(emailChange ? "Đã cập nhật email. Hãy đăng nhập lại bằng địa chỉ mới." : "Email VPay đã được xác minh.");
      } else if (setPassword) {
        const password = fields.get("password");
        if (password !== fields.get("confirmation")) {
          setError("Hai mật khẩu chưa trùng khớp.");
          return;
        }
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

  const title = verify ? (emailChange ? "Xác nhận đổi email đăng nhập" : "Xác minh email VPay") : setPassword ? "Tạo mật khẩu mới" : "Đặt lại mật khẩu";
  const action = verify ? (emailChange ? "Xác nhận email mới" : "Xác minh email") : setPassword ? "Lưu mật khẩu mới" : "Gửi liên kết đặt lại";
  return (
    <Card className="rounded-2xl shadow-elevated">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {!verify && !setPassword && !notice && (
          <CardDescription>Nhập địa chỉ email đăng nhập VPay.</CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {notice && <Alert variant="emerald"><AlertDescription>{notice}</AlertDescription></Alert>}
        {!notice && token !== undefined && (
          verify && !token ? (
            <p className="text-sm text-vpay-muted">Mở liên kết trong email. Bạn có thể yêu cầu gửi lại từ Cài đặt tài khoản.</p>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {!verify && (setPassword ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="new-password">Mật khẩu mới</Label>
                    <Input
                      id="new-password"
                      name="password"
                      type="password"
                      autoComplete="new-password"
                      pattern={PASSWORD_MIN_LENGTH_PATTERN}
                      title={PASSWORD_LENGTH_HINT}
                      aria-describedby="new-password-hint"
                      required
                    />
                    <p id="new-password-hint" className="text-xs text-vpay-muted">{PASSWORD_LENGTH_HINT}</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="confirm-password">Nhập lại mật khẩu</Label>
                    <Input id="confirm-password" name="confirmation" type="password" autoComplete="new-password" required />
                  </div>
                </>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="reset-email">Email</Label>
                  <Input id="reset-email" name="email" type="email" autoComplete="email" maxLength={254} required />
                </div>
              ))}
              <Button type="submit" variant="accent" disabled={busy} className="w-full">
                {busy ? "Đang xử lý…" : action}
              </Button>
            </form>
          )
        )}
        {setPassword && error && (
          <Link className="block text-sm underline" href={VPAY_ROUTES.RESET_PASSWORD} onClick={() => {
            window.history.replaceState(null, "", window.location.pathname);
            setToken(null);
            setError("");
          }}>
            Yêu cầu liên kết mới
          </Link>
        )}
        <Link className="block text-sm text-vpay-muted underline" href={verify && !emailChange ? VPAY_ROUTES.APP_SETTINGS : VPAY_ROUTES.LOGIN}>
          {verify && !emailChange ? "Về cài đặt tài khoản" : "Về trang đăng nhập"}
        </Link>
      </CardContent>
    </Card>
  );
}
