"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { TechDetails } from "@/components/shared/TechDetails";
import { usePublicIdentity } from "@/components/live/session";
import { PASSWORD_LENGTH_HINT } from "@/lib/password";
import { authHref, VPAY_ROUTES } from "@/lib/routes";
import { api } from "@/services/stellar.service";
import { cn } from "@/lib/utils";
import { PasswordStrengthField } from "./PasswordStrengthField";

type AuthMethod = "email" | "wallet";

export function LoginClient({
  destination,
  registering = false,
}: {
  destination: string;
  registering?: boolean;
}) {
  const router = useRouter();
  const { identity, error: sessionError, load, connect } = usePublicIdentity();
  const [method, setMethod] = useState<AuthMethod>("email");
  const [busy, setBusy] = useState(false);
  const [walletBusy, setWalletBusy] = useState(false);
  const [error, setError] = useState("");

  // Controlled form state for clear inline validation
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [acceptPolicy, setAcceptPolicy] = useState(false);
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    password?: string;
    confirmation?: string;
    policy?: string;
  }>({});

  const checkingSession = identity === undefined && !sessionError;
  const fromInvite = /^\/join(?:\/|\?|#|$)/.test(destination);

  useEffect(() => {
    if (identity) router.replace(destination);
  }, [identity, destination, router]);

  function validateEmailForm(): boolean {
    const next: typeof fieldErrors = {};
    const trimmedEmail = email.trim();

    if (registering && name.trim().length < 2) {
      next.name = "Vui lòng nhập tên hiển thị (ít nhất 2 ký tự).";
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      next.email = "Vui lòng nhập địa chỉ email hợp lệ.";
    }
    if (registering) {
      if (password.length < 9) {
        next.password = PASSWORD_LENGTH_HINT;
      }
      if (password !== confirmation) {
        next.confirmation = "Mật khẩu nhập lại chưa khớp.";
      }
      if (!acceptPolicy) {
        next.policy = "Bạn cần đồng ý điều khoản sử dụng để tạo tài khoản.";
      }
    } else if (!password) {
      next.password = "Vui lòng nhập mật khẩu.";
    }

    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || walletBusy || checkingSession || identity) return;
    setError("");

    if (!validateEmailForm()) return;

    setBusy(true);
    try {
      await api(registering ? "auth/register" : "auth/login", {
        email: email.trim(),
        password,
        ...(registering ? { name: name.trim(), acceptPolicy } : {}),
      });
      if (!(await load())) {
        throw new Error("Chưa tải được phiên đăng nhập. Vui lòng thử lại.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  async function handleWalletConnect() {
    if (busy || walletBusy || checkingSession || identity) return;
    setError("");
    setWalletBusy(true);
    try {
      await connect();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể kết nối ví Varial. Kiểm tra tiện ích ví và mạng Testnet."
      );
    } finally {
      setWalletBusy(false);
    }
  }

  const action = registering ? "Tạo tài khoản" : "Đăng nhập";
  const alternateHref = authHref(
    registering ? VPAY_ROUTES.LOGIN : VPAY_ROUTES.REGISTER,
    destination
  );

  return (
    <Card className="rounded-xl border-border bg-surface-lowest shadow-elevated">
      <CardHeader className="space-y-3 border-b border-border pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant="emerald">
            <ShieldCheck className="h-3.5 w-3.5" />
            {registering ? "Tài khoản mới" : "Truy cập VPay"}
          </Badge>
          {fromInvite && (
            <Badge variant="accent">Quay lại lời mời sau khi đăng nhập</Badge>
          )}
        </div>

        <h1
          id="auth-title"
          className="text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl"
        >
          {action}
        </h1>
        <p className="text-sm text-vpay-muted">
          {fromInvite
            ? "Bạn sẽ tự động quay lại trang lời mời giao dịch ngay sau khi xác thực."
            : "Chọn đăng nhập bằng Email (có thể liên kết nhiều ví) hoặc kết nối trực tiếp ví Varial."}
        </p>

        <SegmentedTabs<AuthMethod>
          ariaLabel="Chọn phương thức truy cập"
          value={method}
          onValueChange={(next) => {
            setMethod(next);
            setError("");
          }}
          items={[
            {
              value: "email",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5" />
                  Email
                </span>
              ),
            },
            {
              value: "wallet",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <WalletCards className="h-3.5 w-3.5" />
                  Ví Varial
                </span>
              ),
            },
          ]}
          className="w-full"
        />
      </CardHeader>

      <CardContent className="space-y-5 pt-6">
        {identity ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 rounded-lg border border-border bg-surface-low p-4 text-sm font-medium text-vpay-ink"
          >
            <Loader2 className="h-4 w-4 animate-spin text-vpay-emerald" />
            <span>Đang mở bảng điều khiển VPay…</span>
          </div>
        ) : (
          <>
            {(error || sessionError) && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{error || sessionError}</AlertDescription>
              </Alert>
            )}

            {method === "email" ? (
              <form
                className="space-y-4"
                method="post"
                onSubmit={submitEmail}
                aria-busy={busy}
                noValidate
              >
                {registering && (
                  <div className="space-y-1.5">
                    <Label htmlFor="auth-name">Tên hiển thị</Label>
                    <Input
                      id="auth-name"
                      name="name"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        if (fieldErrors.name) {
                          setFieldErrors((prev) => ({ ...prev, name: undefined }));
                        }
                      }}
                      placeholder="Ví dụ: Nguyễn Minh Anh"
                      autoComplete="name"
                      maxLength={80}
                      aria-invalid={Boolean(fieldErrors.name)}
                      aria-describedby={fieldErrors.name ? "auth-name-error" : undefined}
                      className={cn(fieldErrors.name && "border-vpay-danger")}
                      required
                    />
                    {fieldErrors.name && (
                      <p id="auth-name-error" role="alert" className="text-xs font-medium text-vpay-danger">
                        {fieldErrors.name}
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="auth-email">Email</Label>
                  <Input
                    id="auth-email"
                    name="email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (fieldErrors.email) {
                        setFieldErrors((prev) => ({ ...prev, email: undefined }));
                      }
                    }}
                    placeholder="ban@example.com"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={254}
                    aria-invalid={Boolean(fieldErrors.email)}
                    aria-describedby={fieldErrors.email ? "auth-email-error" : undefined}
                    className={cn(fieldErrors.email && "border-vpay-danger")}
                    required
                  />
                  {fieldErrors.email && (
                    <p id="auth-email-error" role="alert" className="text-xs font-medium text-vpay-danger">
                      {fieldErrors.email}
                    </p>
                  )}
                </div>

                {registering ? (
                  <PasswordStrengthField
                    id="auth-password"
                    label="Mật khẩu"
                    value={password}
                    onChange={(val) => {
                      setPassword(val);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: undefined }));
                      }
                    }}
                    autoComplete="new-password"
                    showStrength
                    error={fieldErrors.password}
                  />
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="auth-password">Mật khẩu</Label>
                      <Link
                        href={VPAY_ROUTES.RESET_PASSWORD}
                        className="text-xs font-semibold text-vpay-emerald hover:underline"
                      >
                        Quên mật khẩu?
                      </Link>
                    </div>
                    <div className="relative">
                      <Input
                        id="auth-password"
                        name="password"
                        type={showLoginPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (fieldErrors.password) {
                            setFieldErrors((prev) => ({ ...prev, password: undefined }));
                          }
                        }}
                        autoComplete="current-password"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        aria-invalid={Boolean(fieldErrors.password)}
                        aria-describedby={fieldErrors.password ? "auth-password-error" : undefined}
                        className={cn("pr-11", fieldErrors.password && "border-vpay-danger")}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((v) => !v)}
                        className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
                        aria-label={showLoginPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      >
                        {showLoginPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    {fieldErrors.password && (
                      <p id="auth-password-error" role="alert" className="text-xs font-medium text-vpay-danger">
                        {fieldErrors.password}
                      </p>
                    )}
                  </div>
                )}

                {registering && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="auth-confirmation">Nhập lại mật khẩu</Label>
                      <div className="relative">
                        <Input
                          id="auth-confirmation"
                          name="confirmation"
                          type={showConfirmPassword ? "text" : "password"}
                          value={confirmation}
                          onChange={(e) => {
                            setConfirmation(e.target.value);
                            if (fieldErrors.confirmation) {
                              setFieldErrors((prev) => ({
                                ...prev,
                                confirmation: undefined,
                              }));
                            }
                          }}
                          autoComplete="new-password"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          aria-invalid={Boolean(fieldErrors.confirmation)}
                          aria-describedby={
                            fieldErrors.confirmation ? "confirmation-error" : undefined
                          }
                          className={cn(
                            "pr-11",
                            fieldErrors.confirmation && "border-vpay-danger"
                          )}
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((v) => !v)}
                          className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
                          aria-label={
                            showConfirmPassword
                              ? "Ẩn mật khẩu nhập lại"
                              : "Hiện mật khẩu nhập lại"
                          }
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      {fieldErrors.confirmation && (
                        <p
                          id="confirmation-error"
                          role="alert"
                          className="text-xs font-medium text-vpay-danger"
                        >
                          {fieldErrors.confirmation}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-start gap-2.5">
                        <Checkbox
                          id="auth-policy"
                          checked={acceptPolicy}
                          onCheckedChange={(checked) => {
                            setAcceptPolicy(Boolean(checked));
                            if (fieldErrors.policy) {
                              setFieldErrors((prev) => ({ ...prev, policy: undefined }));
                            }
                          }}
                          aria-invalid={Boolean(fieldErrors.policy)}
                          aria-describedby={
                            fieldErrors.policy ? "auth-policy-error" : undefined
                          }
                          className="mt-0.5"
                        />
                        <label
                          htmlFor="auth-policy"
                          className="cursor-pointer text-xs leading-relaxed text-vpay-muted"
                        >
                          Tôi đồng ý với{" "}
                          <Link
                            href={VPAY_ROUTES.POLICIES}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-vpay-ink underline underline-offset-2 hover:text-vpay-emerald"
                          >
                            điều khoản sử dụng và chính sách ký quỹ VPay
                          </Link>
                          .
                        </label>
                      </div>
                      {fieldErrors.policy && (
                        <p
                          id="auth-policy-error"
                          role="alert"
                          className="text-xs font-medium text-vpay-danger"
                        >
                          {fieldErrors.policy}
                        </p>
                      )}
                    </div>
                  </>
                )}

                <Button
                  type="submit"
                  variant="accent"
                  size="lg"
                  className="w-full"
                  disabled={busy || checkingSession}
                >
                  {busy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {registering ? "Đang tạo tài khoản…" : "Đang đăng nhập…"}
                    </>
                  ) : (
                    <>
                      {action}
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </Button>

                {checkingSession && (
                  <p className="text-center text-xs text-vpay-muted" role="status">
                    Đang kiểm tra phiên đăng nhập…
                  </p>
                )}
              </form>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-border bg-surface-low p-4 text-sm leading-relaxed text-vpay-ink">
                  <p className="font-semibold">Đăng nhập trực tiếp bằng ví Varial</p>
                  <p className="mt-1 text-xs text-vpay-muted">
                    Mở tiện ích Varial (Freighter), chọn mạng Stellar Testnet và ký xác nhận sở hữu ví. Không tốn phí mạng khi đăng nhập.
                  </p>
                </div>

                <Button
                  type="button"
                  variant="accent"
                  size="lg"
                  className="w-full"
                  disabled={walletBusy || checkingSession}
                  onClick={() => void handleWalletConnect()}
                >
                  {walletBusy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Đang chờ xác nhận trong ví…
                    </>
                  ) : (
                    <>
                      <WalletCards className="h-4 w-4" />
                      Kết nối ví Varial ngay
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </Button>

                <TechDetails summary="Chi tiết kỹ thuật xác thực ví">
                  VPay sử dụng thách thức ký thông điệp chuẩn SEP-53 (Ed25519) trên mạng Stellar Testnet và lưu phiên bằng cookie bảo mật HttpOnly. Khóa bí mật không bao giờ rời khỏi ví Varial.
                </TechDetails>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <Link
                    href={VPAY_ROUTES.ONBOARDING}
                    className="font-semibold text-vpay-emerald hover:underline"
                  >
                    Thiết lập ví lần đầu
                  </Link>
                  <Link
                    href={authHref(VPAY_ROUTES.RECOVERY, destination)}
                    className="font-medium text-vpay-muted hover:text-vpay-ink hover:underline"
                  >
                    Khôi phục truy cập ví
                  </Link>
                </div>
              </div>
            )}

            <div className="space-y-2 border-t border-border pt-4 text-center text-sm text-vpay-muted">
              <div>
                {registering ? "Đã có tài khoản VPay?" : "Chưa có tài khoản VPay?"}{" "}
                <Link
                  href={alternateHref}
                  className="font-semibold text-vpay-ink underline underline-offset-4 hover:text-vpay-emerald"
                >
                  {registering ? "Đăng nhập" : "Tạo tài khoản"}
                </Link>
              </div>
              {!registering && method === "email" && (
                <div>
                  <Link
                    href={authHref(VPAY_ROUTES.RECOVERY, destination)}
                    className="text-xs font-medium text-vpay-muted hover:text-vpay-emerald hover:underline"
                  >
                    Truy cập hoặc khôi phục tài khoản ví
                  </Link>
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
