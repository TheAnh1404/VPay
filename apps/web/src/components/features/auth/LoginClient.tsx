"use client";

import { useEffect, useState, type ComponentProps, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { usePublicIdentity } from "@/components/live/session";
import { PASSWORD_LENGTH_HINT, PASSWORD_MIN_LENGTH_PATTERN } from "@/lib/password";
import { authHref, VPAY_ROUTES } from "@/lib/routes";
import { api } from "@/services/stellar.service";
import styles from "./account-access.module.css";

function PasswordControl({ id, ...props }: Omit<ComponentProps<typeof Input>, "type" | "className">) {
  const [visible, setVisible] = useState(false);
  const confirmation = id === "auth-confirmation";
  return (
    <div className={styles.passwordControl}>
      <Input
        {...props}
        id={id}
        type={visible ? "text" : "password"}
        className={styles.input}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      <button
        className={styles.reveal}
        type="button"
        aria-controls={id}
        aria-label={`${visible ? "Ẩn" : "Hiện"} ${confirmation ? "mật khẩu nhập lại" : "mật khẩu"}`}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? "Ẩn" : "Hiện"}
      </button>
    </div>
  );
}

export function LoginClient({ destination, registering = false }: {
  destination: string;
  registering?: boolean;
}) {
  const router = useRouter();
  const { identity, error: sessionError, load } = usePublicIdentity();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmationError, setConfirmationError] = useState(false);
  const checkingSession = identity === undefined && !sessionError;
  const fromInvite = /^\/join(?:\/|\?|#|$)/.test(destination);

  useEffect(() => {
    if (identity) router.replace(destination);
  }, [identity, destination, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || checkingSession || identity) return;
    setError("");
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (registering && password !== form.get("confirmation")) {
      setConfirmationError(true);
      event.currentTarget.querySelector<HTMLInputElement>("#auth-confirmation")?.focus();
      return;
    }
    setConfirmationError(false);
    setBusy(true);
    try {
      await api(registering ? "auth/register" : "auth/login", {
        email: form.get("email"),
        password,
        ...(registering ? { name: form.get("name"), acceptPolicy: form.get("policy") === "on" } : {}),
      });
      if (!(await load())) throw new Error("Chưa tải được phiên. Vui lòng thử lại.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }

  const action = registering ? "Tạo tài khoản" : "Đăng nhập";
  const alternateHref = authHref(registering ? VPAY_ROUTES.LOGIN : VPAY_ROUTES.REGISTER, destination);
  const submitLabel = busy
    ? (registering ? "Đang tạo tài khoản…" : "Đang đăng nhập…")
    : action;

  return (
    <div className={styles.accessForm}>
      <div className={styles.heading}>
        <h1 id="auth-title">{action}</h1>
        {fromInvite && <p>Bạn sẽ quay lại lời mời giao dịch sau khi đăng nhập.</p>}
      </div>

      {identity ? (
        <p className={styles.notice} role="status">Đang mở VPay…</p>
      ) : (
        <>
          {(error || sessionError) && <p className={styles.error} role="alert">{error || sessionError}</p>}
          <form className={styles.form} method="post" onSubmit={submit} aria-busy={busy}>
            {registering && (
              <div className={styles.field}>
                <label htmlFor="auth-name">Tên hiển thị</label>
                <Input id="auth-name" name="name" autoComplete="name" maxLength={80} className={styles.input} required />
              </div>
            )}
            <div className={styles.field}>
              <label htmlFor="auth-email">Email</label>
              <Input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                className={styles.input}
                required
              />
            </div>
            <div className={styles.field}>
              <div className={styles.labelRow}>
                <label htmlFor="auth-password">Mật khẩu</label>
                {!registering && <Link href={VPAY_ROUTES.RESET_PASSWORD}>Quên mật khẩu?</Link>}
              </div>
              <PasswordControl
                id="auth-password"
                name="password"
                autoComplete={registering ? "new-password" : "current-password"}
                pattern={registering ? PASSWORD_MIN_LENGTH_PATTERN : undefined}
                title={registering ? PASSWORD_LENGTH_HINT : undefined}
                aria-describedby={registering ? "password-hint" : undefined}
                onInput={() => setConfirmationError(false)}
                required
              />
              {registering && <p id="password-hint" className={styles.hint}>{PASSWORD_LENGTH_HINT}</p>}
            </div>
            {registering && (
              <>
                <div className={styles.field}>
                  <label htmlFor="auth-confirmation">Nhập lại mật khẩu</label>
                  <PasswordControl
                    id="auth-confirmation"
                    name="confirmation"
                    autoComplete="new-password"
                    aria-invalid={confirmationError}
                    aria-describedby={confirmationError ? "confirmation-error" : undefined}
                    onInput={() => setConfirmationError(false)}
                    required
                  />
                  {confirmationError && (
                    <p id="confirmation-error" className={styles.fieldError} role="alert">
                      Mật khẩu nhập lại chưa khớp.
                    </p>
                  )}
                </div>
                <div className={styles.consent}>
                  <input id="auth-policy" name="policy" type="checkbox" required aria-describedby="auth-policy-link" />
                  <div>
                    <label htmlFor="auth-policy">Tôi đồng ý với</label>{" "}
                    <Link id="auth-policy-link" href={VPAY_ROUTES.POLICIES} target="_blank" rel="noopener noreferrer">
                      điều khoản sử dụng VPay Testnet
                    </Link>.
                  </div>
                </div>
              </>
            )}
            <button className={styles.submit} type="submit" disabled={busy || checkingSession}>
              {submitLabel}
            </button>
            {(busy || checkingSession) && (
              <span className="sr-only" role="status">{busy ? submitLabel : "Đang kiểm tra phiên đăng nhập…"}</span>
            )}
          </form>

          <div className={styles.switchAccount}>
            {registering ? "Đã có tài khoản?" : "Chưa có tài khoản?"}{" "}
            <Link href={alternateHref}>{registering ? "Đăng nhập" : "Tạo tài khoản"}</Link>
          </div>
          {!registering && (
            <Link className={styles.walletRecovery} href={authHref(VPAY_ROUTES.RECOVERY, destination)}>
              Truy cập tài khoản ví cũ
            </Link>
          )}
        </>
      )}
    </div>
  );
}
