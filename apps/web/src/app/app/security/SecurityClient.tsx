"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  KeyRound,
  LogOut,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAccount } from "@/components/live/session";
import { truncateMiddle } from "@/lib/formatters";
import { PASSWORD_LENGTH_HINT, PASSWORD_MIN_LENGTH_PATTERN } from "@/lib/password";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { api } from "@/services/stellar.service";

export function SecurityClient() {
  const session = useAccount();
  const { user } = session;

  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function handlePasswordChange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setNotice("");
    setError("");
    if (data.get("password") !== data.get("confirmation")) {
      setError("Mật khẩu nhập lại chưa khớp.");
      return;
    }
    setBusy(true);
    try {
      await api("auth/password/change", {
        currentPassword: data.get("currentPassword"),
        password: data.get("password"),
      });
      form.reset();
      await session.load();
      setNotice("Đã đổi mật khẩu và đăng xuất các phiên trước đó.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chưa thể đổi mật khẩu.");
    } finally {
      setBusy(false);
    }
  }

  const handleReauth = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError("");
    setNotice("");
    if (user.email && !password) {
      setError("Vui lòng nhập mật khẩu để xác thực lại.");
      return;
    }
    setBusy(true);
    try {
      if (user.email) {
        await api<{ ok: boolean }>("auth/login", {
          email: user.email,
          password,
        });
        setPassword("");
        await session.load();
        setNotice(
          "Đã xác thực lại tài khoản email thành công. Cửa sổ xác thực đặc quyền 10 phút mới đã được làm mới."
        );
        return;
      }
      await session.connect();
      setNotice(
        "Đã xác thực lại thành công bằng chữ ký SEP-53 trên ví Varial. Cửa sổ xác thực mới có hiệu lực 10 phút."
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể xác thực lại."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLogoutCurrent = async () => {
    setBusy(true);
    setError("");
    try {
      await session.disconnect();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Đăng xuất phiên hiện tại thất bại."
      );
      setBusy(false);
    }
  };

  const handleLogoutAll = async () => {
    if (
      !window.confirm(
        "Đăng xuất mọi thiết bị dùng cùng phương thức đăng nhập? Thao tác này yêu cầu xác thực trong vòng 10 phút."
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await escrowService.logoutAll();
      session.clear();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể đăng xuất mọi thiết bị. Hãy xác thực lại rồi thử lại."
      );
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <Button asChild variant="outline" size="sm">
          <Link href={VPAY_ROUTES.APP_SETTINGS}>
            <ArrowLeft className="h-4 w-4" />
            Quay lại Cài đặt tài khoản
          </Link>
        </Button>
        <Badge variant="emerald" className="font-mono-tabular">
          {user.email ?? (user.address ? truncateMiddle(user.address, 6, 5) : user.name)}
        </Badge>
      </div>

      <Alert variant="info">
        <Clock className="h-4 w-4" />
        <AlertTitle>Cửa sổ xác thực đặc quyền 10 phút (600 giây)</AlertTitle>
        <AlertDescription className="text-xs leading-relaxed">
          Phiên đăng nhập có thời hạn 24 giờ. Để đăng xuất mọi thiết bị dùng cùng
          phương thức đăng nhập, hãy đăng nhập hoặc xác thực lại trong vòng 10 phút.
        </AlertDescription>
      </Alert>

      {notice && (
        <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
          <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
          <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
            {notice}
          </AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="h-4 w-4 text-vpay-emerald" />
              {user.email ? "Xác thực lại mật khẩu" : "Xác thực lại bằng ví"}
            </CardTitle>
            <CardDescription>
              {user.email
                ? "Nhập mật khẩu tài khoản email để làm mới cửa sổ xác thực 10 phút mà không cần đăng xuất."
                : "Ký thông điệp mới bằng ví Varial để làm mới thời hạn 10 phút."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-5 text-xs">
            {user.email ? (
              <form onSubmit={(e) => void handleReauth(e)} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="security-reauth-password">
                    Mật khẩu cho {user.email}
                  </Label>
                  <Input
                    id="security-reauth-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Nhập mật khẩu hiện tại..."
                    disabled={busy}
                    required
                  />
                </div>
                <Button
                  type="submit"
                  variant="accent"
                  disabled={busy || !password}
                >
                  <ShieldCheck className="h-4 w-4" />
                  {busy ? "Đang xác thực…" : "Xác thực lại phiên (10 phút)"}
                </Button>
              </form>
            ) : (
              <>
                <p className="leading-relaxed text-vpay-muted">
                  Không tốn phí gas trên Stellar. Chỉ ký xác nhận quyền sở hữu khóa
                  cá nhân ngoài chuỗi (off-chain SEP-53).
                </p>
                <Button
                  type="button"
                  variant="accent"
                  disabled={busy}
                  onClick={() => void handleReauth()}
                >
                  <ShieldCheck className="h-4 w-4" />
                  {busy ? "Đang xử lý…" : "Xác thực lại bằng Varial"}
                </Button>
              </>
            )}
          </CardContent>
        </Card>

        {user.email && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Đổi mật khẩu</CardTitle>
              <CardDescription id="change-password-hint">{PASSWORD_LENGTH_HINT}</CardDescription>
            </CardHeader>
            <CardContent>
              <form className="space-y-3" onSubmit={(event) => void handlePasswordChange(event)}>
                <div className="space-y-1">
                  <Label htmlFor="change-current">Mật khẩu hiện tại</Label>
                  <Input id="change-current" name="currentPassword" type="password" autoComplete="current-password" required />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="change-new">Mật khẩu mới</Label>
                  <Input
                    id="change-new"
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    pattern={PASSWORD_MIN_LENGTH_PATTERN}
                    title={PASSWORD_LENGTH_HINT}
                    aria-describedby="change-password-hint"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="change-confirm">Nhập lại mật khẩu mới</Label>
                  <Input id="change-confirm" name="confirmation" type="password" autoComplete="new-password" required />
                </div>
                <Button type="submit" disabled={busy}>Lưu mật khẩu mới</Button>
              </form>
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-4 w-4 text-vpay-danger" />
              Quản lý phiên đăng nhập
            </CardTitle>
            <CardDescription>
              Thu hồi phiên hiện tại hoặc toàn bộ phiên trên mọi trình duyệt
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 pt-5">
            <Button
              type="button"
              variant="outline"
              className="w-full justify-start"
              disabled={busy}
              onClick={() => void handleLogoutCurrent()}
            >
              <LogOut className="h-4 w-4" />
              Đăng xuất phiên hiện tại
            </Button>

            <Button
              type="button"
              variant="destructive"
              className="w-full justify-start"
              disabled={busy}
              onClick={() => void handleLogoutAll()}
            >
              <ShieldAlert className="h-4 w-4" />
              Đăng xuất tất cả thiết bị
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
