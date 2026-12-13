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
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { useAccount } from "@/components/live/session";
import { errorMessage, isFreshAuthError } from "@/lib/errors";
import { truncateMiddle } from "@/lib/formatters";
import { PASSWORD_LENGTH_HINT, PASSWORD_MIN_LENGTH_PATTERN } from "@/lib/password";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { api } from "@/services/stellar.service";

interface SectionFeedback {
  type: "success" | "error";
  message: string;
}

function SectionFeedbackAlert({ feedback }: { feedback: SectionFeedback | null }) {
  if (!feedback) return null;
  if (feedback.type === "error") {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription className="text-xs">{feedback.message}</AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
      <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
      <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
        {feedback.message}
      </AlertDescription>
    </Alert>
  );
}

export function SecurityClient() {
  const session = useAccount();
  const { user } = session;
  const { pushToast } = useToast();

  const [reauthBusy, setReauthBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [logoutCurrentBusy, setLogoutCurrentBusy] = useState(false);
  const [logoutAllBusy, setLogoutAllBusy] = useState(false);
  const [logoutAllConfirmOpen, setLogoutAllConfirmOpen] = useState(false);

  const [password, setPassword] = useState("");
  const [reauthFeedback, setReauthFeedback] = useState<SectionFeedback | null>(null);
  const [passwordFeedback, setPasswordFeedback] = useState<SectionFeedback | null>(null);
  const [sessionFeedback, setSessionFeedback] = useState<SectionFeedback | null>(null);

  async function handlePasswordChange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPasswordFeedback(null);

    if (data.get("password") !== data.get("confirmation")) {
      setPasswordFeedback({
        type: "error",
        message: "Mật khẩu nhập lại chưa khớp.",
      });
      return;
    }

    setPasswordBusy(true);
    try {
      await api("auth/password/change", {
        currentPassword: data.get("currentPassword"),
        password: data.get("password"),
      });
      form.reset();
      await session.load();
      const msg = "Đã đổi mật khẩu và đăng xuất các phiên trước đó.";
      setPasswordFeedback({ type: "success", message: msg });
      pushToast({ tone: "emerald", title: "Đã đổi mật khẩu", description: msg });
    } catch (cause) {
      const msg = errorMessage(cause, "Chưa thể đổi mật khẩu.");
      setPasswordFeedback({ type: "error", message: msg });
      pushToast({ tone: "destructive", title: "Đổi mật khẩu thất bại", description: msg });
    } finally {
      setPasswordBusy(false);
    }
  }

  const handleReauth = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setReauthFeedback(null);
    if (user.email && !password) {
      setReauthFeedback({
        type: "error",
        message: "Vui lòng nhập mật khẩu để xác thực lại.",
      });
      return;
    }
    setReauthBusy(true);
    try {
      if (user.email) {
        await api<{ ok: boolean }>("auth/login", {
          email: user.email,
          password,
        });
        setPassword("");
        await session.load();
        const msg =
          "Đã xác thực lại tài khoản email thành công. Cửa sổ xác thực đặc quyền 10 phút mới đã được làm mới.";
        setReauthFeedback({ type: "success", message: msg });
        pushToast({ tone: "emerald", title: "Đã làm mới phiên 10 phút" });
        return;
      }
      await session.connect();
      const msg =
        "Đã xác thực lại thành công bằng ví Varial. Cửa sổ xác thực mới có hiệu lực 10 phút.";
      setReauthFeedback({ type: "success", message: msg });
      pushToast({ tone: "emerald", title: "Đã làm mới phiên 10 phút" });
    } catch (err) {
      const msg = errorMessage(err, "Không thể xác thực lại.");
      setReauthFeedback({ type: "error", message: msg });
      pushToast({ tone: "destructive", title: "Xác thực lại thất bại", description: msg });
    } finally {
      setReauthBusy(false);
    }
  };

  const handleLogoutCurrent = async () => {
    setLogoutCurrentBusy(true);
    setSessionFeedback(null);
    try {
      await session.disconnect();
    } catch (err) {
      const msg = errorMessage(err, "Đăng xuất phiên hiện tại thất bại.");
      setSessionFeedback({ type: "error", message: msg });
      pushToast({ tone: "destructive", title: "Đăng xuất thất bại", description: msg });
      setLogoutCurrentBusy(false);
    }
  };

  const handleLogoutAllConfirm = async () => {
    setLogoutAllBusy(true);
    setSessionFeedback(null);
    try {
      await escrowService.logoutAll();
      setLogoutAllConfirmOpen(false);
      pushToast({
        tone: "emerald",
        title: "Đã đăng xuất tất cả thiết bị",
      });
      session.clear();
    } catch (err) {
      const msg = isFreshAuthError(err)
        ? "Phiên xác thực đã quá 10 phút. Vui lòng xác thực lại ở mục bên cạnh rồi thử lại."
        : errorMessage(err, "Không thể đăng xuất mọi thiết bị. Hãy xác thực lại rồi thử lại.");
      setSessionFeedback({ type: "error", message: msg });
      setLogoutAllConfirmOpen(false);
      pushToast({
        tone: "destructive",
        title: "Chưa thể đăng xuất tất cả thiết bị",
        description: msg,
      });
    } finally {
      setLogoutAllBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="outline" size="sm" className="min-h-9">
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
        <AlertTitle>Cửa sổ xác thực đặc quyền 10 phút</AlertTitle>
        <AlertDescription className="text-xs leading-relaxed">
          Phiên đăng nhập có thời hạn 24 giờ. Để đăng xuất mọi thiết bị dùng cùng
          phương thức đăng nhập, hãy đăng nhập hoặc xác thực lại trong vòng 10 phút.
        </AlertDescription>
      </Alert>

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
                : "Ký xác nhận bằng ví Varial để làm mới thời hạn 10 phút."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-5 text-xs">
            <SectionFeedbackAlert feedback={reauthFeedback} />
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
                    disabled={reauthBusy}
                    required
                  />
                </div>
                <Button
                  type="submit"
                  variant="accent"
                  disabled={reauthBusy || !password}
                  className="min-h-9"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {reauthBusy ? "Đang xác thực…" : "Xác thực lại phiên (10 phút)"}
                </Button>
              </form>
            ) : (
              <>
                <p className="leading-relaxed text-vpay-muted">
                  Không tốn phí mạng trên Stellar. Chỉ ký xác nhận quyền sở hữu ví
                  ngoài chuỗi qua Varial.
                </p>
                <Button
                  type="button"
                  variant="accent"
                  disabled={reauthBusy}
                  onClick={() => void handleReauth()}
                  className="min-h-9"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {reauthBusy ? "Đang xử lý…" : "Xác thực lại bằng Varial"}
                </Button>
              </>
            )}
          </CardContent>
        </Card>

        {user.email && (
          <Card>
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">Đổi mật khẩu</CardTitle>
              <CardDescription id="change-password-hint">{PASSWORD_LENGTH_HINT}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <SectionFeedbackAlert feedback={passwordFeedback} />
              <form className="space-y-3" onSubmit={(event) => void handlePasswordChange(event)}>
                <div className="space-y-1">
                  <Label htmlFor="change-current">Mật khẩu hiện tại</Label>
                  <Input
                    id="change-current"
                    name="currentPassword"
                    type="password"
                    autoComplete="current-password"
                    disabled={passwordBusy}
                    required
                  />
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
                    disabled={passwordBusy}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="change-confirm">Nhập lại mật khẩu mới</Label>
                  <Input
                    id="change-confirm"
                    name="confirmation"
                    type="password"
                    autoComplete="new-password"
                    disabled={passwordBusy}
                    required
                  />
                </div>
                <Button type="submit" disabled={passwordBusy} className="min-h-9">
                  {passwordBusy ? "Đang cập nhật…" : "Lưu mật khẩu mới"}
                </Button>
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
            <SectionFeedbackAlert feedback={sessionFeedback} />

            <Button
              type="button"
              variant="outline"
              className="min-h-9 w-full justify-start"
              disabled={logoutCurrentBusy || logoutAllBusy}
              onClick={() => void handleLogoutCurrent()}
            >
              <LogOut className="h-4 w-4" />
              {logoutCurrentBusy ? "Đang đăng xuất…" : "Đăng xuất phiên hiện tại"}
            </Button>

            <Button
              type="button"
              variant="destructive"
              className="min-h-9 w-full justify-start"
              disabled={logoutCurrentBusy || logoutAllBusy}
              onClick={() => setLogoutAllConfirmOpen(true)}
            >
              <ShieldAlert className="h-4 w-4" />
              Đăng xuất tất cả thiết bị
            </Button>
          </CardContent>
        </Card>
      </div>

      <ConfirmActionDialog
        open={logoutAllConfirmOpen}
        onOpenChange={setLogoutAllConfirmOpen}
        tone="destructive"
        title="Đăng xuất tất cả thiết bị?"
        description="Mọi phiên đăng nhập dùng cùng phương thức hiện tại trên các thiết bị khác sẽ bị thu hồi ngay lập tức. Thao tác này yêu cầu bạn đã xác thực trong vòng 10 phút."
        confirmLabel="Đăng xuất tất cả"
        busy={logoutAllBusy}
        onConfirm={handleLogoutAllConfirm}
      />
    </div>
  );
}
