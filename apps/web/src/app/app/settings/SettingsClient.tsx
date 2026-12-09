"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Shield,
  User,
  Wallet,
  WalletCards,
  Loader2,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { IdentityVerificationCard } from "@/components/features/auth/IdentityVerificationCard";
import { NotificationPreferencesCard } from "@/components/features/auth/NotificationPreferencesCard";
import { CopyButton } from "@/components/features/checkout/CopyButton";
import { truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { api } from "@/services/stellar.service";

export function SettingsClient() {
  const session = useAccount();
  const { user } = session;

  const [name, setName] = useState(user.name);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [sendingVerification, setSendingVerification] = useState(false);
  const [changingEmail, setChangingEmail] = useState(false);
  const [connectingWallet, setConnectingWallet] = useState(false);

  const linkedWallets = user.wallets?.length
    ? user.wallets
    : user.address
      ? [user.address]
      : [];

  async function handleConnectWallet() {
    setError("");
    setNotice("");
    setConnectingWallet(true);
    try {
      const prevWallets = linkedWallets;
      const address = await session.connect();
      if (user.email && prevWallets.includes(address)) {
        setNotice(
          `Ví ${truncateMiddle(address, 6, 4)} đã được liên kết với tài khoản. Hãy chuyển sang ví khác trong Varial rồi bấm lại để liên kết thêm ví.`
        );
      } else {
        setNotice(
          `Đã kết nối và xác minh ví ${truncateMiddle(address, 6, 4)} bằng chữ ký SEP-53.`
        );
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Không thể kết nối ví Varial."
      );
    } finally {
      setConnectingWallet(false);
    }
  }

  async function requestEmailChange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setChangingEmail(true);
    setError("");
    setNotice("");
    try {
      await api("auth/email/change", {
        email: fields.get("email"),
        currentPassword: fields.get("password"),
      });
      form.reset();
      setNotice("Hãy kiểm tra hộp thư mới để xác nhận. Địa chỉ đăng nhập hiện tại vẫn dùng được cho đến lúc xác nhận.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chưa thể đổi email đăng nhập.");
    } finally {
      setChangingEmail(false);
    }
  }

  async function requestVerification() {
    setSendingVerification(true);
    setError("");
    setNotice("");
    try {
      await api("auth/email/request", {});
      setNotice("Đã yêu cầu gửi liên kết xác minh. Hãy kiểm tra hộp thư.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chưa thể gửi liên kết xác minh.");
    } finally {
      setSendingVerification(false);
    }
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    if (!cleaned) {
      setError("Tên hiển thị không được để trống.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await escrowService.updateMe(cleaned);
      await session.load();
      setNotice("Đã lưu tên hiển thị mới.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể cập nhật thông tin tài khoản."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {user.tradingRestricted && (
        <Alert>
          <AlertDescription>
            Tài khoản đang bị hạn chế tạo, tham gia và ký quỹ giao dịch mới. Bạn vẫn có thể xử lý giao dịch đã ký quỹ và gửi yêu cầu hỗ trợ.
          </AlertDescription>
        </Alert>
      )}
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

      {user.email && <IdentityVerificationCard emailVerified={Boolean(user.emailVerified)} />}
      {user.email && <NotificationPreferencesCard />}
      {user.email && user.emailDeliveryEnabled && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Đổi email đăng nhập</CardTitle>
            <CardDescription>VPay gửi liên kết xác nhận vào hộp thư mới.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-3" onSubmit={(event) => void requestEmailChange(event)}>
              <div className="space-y-1">
                <Label htmlFor="profile-new-email">Email mới</Label>
                <Input id="profile-new-email" name="email" type="email" autoComplete="email" maxLength={254} required />
              </div>
              <div className="space-y-1">
                <Label htmlFor="profile-email-password">Mật khẩu hiện tại</Label>
                <Input id="profile-email-password" name="password" type="password" autoComplete="current-password" required />
              </div>
              <Button type="submit" variant="outline" disabled={changingEmail}>Gửi liên kết xác nhận</Button>
            </form>
          </CardContent>
        </Card>
      )}
      <Button asChild variant="outline">
        <Link href={VPAY_ROUTES.APP_SUPPORT}>Gửi và theo dõi yêu cầu hỗ trợ</Link>
      </Button>
      {/* Wallet & Role Identity */}
      <Card>
        <CardHeader className="border-b border-border pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Wallet className="h-4 w-4 text-vpay-emerald" />
            Tài khoản VPay
          </CardTitle>
          <CardDescription>
            Bạn chọn ví khi giao dịch cần ký hoặc nhận tiền.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 pt-5 text-sm">
          {user.email && (
            <div className="rounded-xl border border-border bg-surface-low p-4">
              <div className="text-xs font-semibold text-vpay-muted">Email đăng nhập</div>
              <p className="mt-1 break-all font-medium text-vpay-ink">{user.email}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge variant={user.emailVerified ? "emerald" : "outline"}>
                  {user.emailVerified ? "Đã xác minh" : "Chưa xác minh"}
                </Badge>
                {!user.emailVerified && user.emailDeliveryEnabled && (
                  <Button type="button" size="sm" variant="outline" onClick={requestVerification} disabled={sendingVerification}>
                    {sendingVerification ? "Đang gửi yêu cầu…" : "Gửi lại liên kết xác minh"}
                  </Button>
                )}
              </div>
            </div>
          )}
          <div className="space-y-3 rounded-xl border border-border bg-surface-low p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Ví đã dùng trên Stellar Testnet
              </div>
              {!user.disabled && (
                <Button
                  type="button"
                  size="sm"
                  variant={linkedWallets.length === 0 ? "accent" : "outline"}
                  disabled={connectingWallet}
                  onClick={() => void handleConnectWallet()}
                >
                  {connectingWallet ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <WalletCards className="h-3.5 w-3.5" />
                  )}
                  {connectingWallet
                    ? "Đang kết nối…"
                    : linkedWallets.length === 0
                      ? "Kết nối ví Varial"
                      : user.email
                        ? "Liên kết thêm ví"
                        : "Đổi / xác thực lại ví"}
                </Button>
              )}
            </div>
            {linkedWallets.map((address) => (
              <div
                key={address}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-lowest px-3 py-2"
              >
                <code className="break-all font-mono-tabular text-xs font-bold text-vpay-ink">
                  {address}
                </code>
                <CopyButton value={address} label="Sao chép" size="sm" />
              </div>
            ))}
            {linkedWallets.length === 0 && (
              <p className="text-xs text-vpay-muted">
                Chưa có ví nào. Kết nối ví Varial (Freighter) để tạo giao dịch, bật trustline USDC và nhận giải ngân.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="emerald">Stellar Testnet</Badge>
            {user.admin && <Badge variant="default">Quản trị viên (Admin)</Badge>}
            {Boolean(user.resolver) && !user.admin && (
              <Badge variant="info">Trọng tài viên (Resolver)</Badge>
            )}
            {user.disabled ? (
              <Badge variant="destructive">Đang bị hạn chế</Badge>
            ) : (
              <Badge variant="secondary">Trạng thái: Hoạt động</Badge>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Profile Name Form */}
      <Card>
        <CardHeader className="border-b border-border pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <User className="h-4 w-4 text-vpay-ink" />
            Hồ sơ hiển thị
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-5">
          <form onSubmit={handleSaveProfile} className="space-y-4 max-w-md">
            <div className="space-y-2">
              <Label htmlFor="profile-name">Tên hiển thị</Label>
              <Input
                id="profile-name"
                value={name}
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <p className="text-[11px] text-vpay-muted">
                Hiển thị cho đối tác khi bạn tạo giao dịch hoặc gửi lời mời.
              </p>
            </div>
            <Button type="submit" variant="accent" disabled={saving}>
              {saving ? "Đang lưu..." : "Lưu thay đổi"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Link to Security & Sessions */}
      <Card>
        <CardHeader className="border-b border-border pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Shield className="h-4 w-4 text-vpay-emerald" />
            Bảo mật &amp; Phiên đăng nhập
          </CardTitle>
          <CardDescription>
            Quản lý phiên đăng nhập và đăng xuất trên các thiết bị.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <Button asChild variant="outline">
            <Link href={VPAY_ROUTES.APP_SECURITY}>
              Mở trang bảo mật
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
