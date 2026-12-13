"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Loader2,
  RefreshCw,
  Shield,
  User,
  Wallet,
  WalletCards,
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
import { useToast } from "@/components/ui/toast";
import { useAccount } from "@/components/live/session";
import { IdentityVerificationCard } from "@/components/features/auth/IdentityVerificationCard";
import { NotificationPreferencesCard } from "@/components/features/auth/NotificationPreferencesCard";
import { CopyButton } from "@/components/features/checkout/CopyButton";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { errorMessage } from "@/lib/errors";
import { formatAssetFromBaseUnits, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { api } from "@/services/stellar.service";
import type { LiveWalletOverview } from "@/types/vpay";

interface SectionFeedback {
  type: "success" | "error";
  message: string;
}

function InlineFeedback({ feedback }: { feedback: SectionFeedback | null }) {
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

export function SettingsClient() {
  const session = useAccount();
  const { user } = session;
  const { pushToast } = useToast();

  const [name, setName] = useState(user.name);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<SectionFeedback | null>(null);

  const [sendingVerification, setSendingVerification] = useState(false);
  const [changingEmail, setChangingEmail] = useState(false);
  const [emailChangeFeedback, setEmailChangeFeedback] = useState<SectionFeedback | null>(null);

  const [connectingWallet, setConnectingWallet] = useState(false);
  const [walletFeedback, setWalletFeedback] = useState<SectionFeedback | null>(null);
  const [walletDetails, setWalletDetails] = useState<Record<string, LiveWalletOverview>>({});
  const [walletErrors, setWalletErrors] = useState<Record<string, string>>({});
  const [loadingWallets, setLoadingWallets] = useState(false);
  const [enablingTrustlineFor, setEnablingTrustlineFor] = useState<string | null>(null);

  // Resync profile name input whenever the session user changes.
  useEffect(() => {
    setName(user.name);
  }, [user.name]);

  const linkedWallets = useMemo(
    () =>
      user.wallets?.length
        ? user.wallets
        : user.address
          ? [user.address]
          : [],
    [user.address, user.wallets]
  );

  const loadWalletBalances = useCallback(async () => {
    if (linkedWallets.length === 0) {
      setWalletDetails({});
      setWalletErrors({});
      return;
    }
    setLoadingWallets(true);
    try {
      const results = await Promise.allSettled(
        linkedWallets.map(async (address) => ({
          address,
          data: await escrowService.getWallet(address),
        }))
      );
      const nextDetails: Record<string, LiveWalletOverview> = {};
      const nextErrors: Record<string, string> = {};
      results.forEach((result, idx) => {
        const address = linkedWallets[idx];
        if (result.status === "fulfilled") {
          nextDetails[address] = result.value.data;
        } else {
          nextErrors[address] = errorMessage(
            result.reason,
            "Không thể truy vấn số dư ví trên Stellar Testnet."
          );
        }
      });
      setWalletDetails(nextDetails);
      setWalletErrors(nextErrors);
    } finally {
      setLoadingWallets(false);
    }
  }, [linkedWallets]);

  useEffect(() => {
    void loadWalletBalances();
  }, [loadWalletBalances]);

  async function handleEnableTrustline(address: string, issuer?: string) {
    setWalletFeedback(null);
    setEnablingTrustlineFor(address);
    try {
      await escrowService.enableUsdcTrustline(address, issuer);
      await loadWalletBalances();
      const msg = `Đã kích hoạt nhận USDC cho ví ${truncateMiddle(address, 6, 4)} thành công.`;
      setWalletFeedback({ type: "success", message: msg });
      pushToast({ tone: "emerald", title: "Đã bật USDC cho ví", description: msg });
    } catch (cause) {
      const msg = errorMessage(cause, "Không thể kích hoạt USDC cho ví.");
      setWalletFeedback({ type: "error", message: msg });
      pushToast({ tone: "destructive", title: "Kích hoạt USDC thất bại", description: msg });
    } finally {
      setEnablingTrustlineFor(null);
    }
  }

  async function handleConnectWallet() {
    setWalletFeedback(null);
    setConnectingWallet(true);
    try {
      const prevWallets = linkedWallets;
      const address = await session.connect();
      const msg =
        user.email && prevWallets.includes(address)
          ? `Ví ${truncateMiddle(address, 6, 4)} đã được liên kết với tài khoản. Hãy chuyển sang ví khác trong Varial rồi bấm lại để liên kết thêm ví.`
          : `Đã kết nối và xác minh ví ${truncateMiddle(address, 6, 4)} thành công.`;
      setWalletFeedback({ type: "success", message: msg });
      pushToast({ tone: "emerald", title: "Đã cập nhật ví Varial", description: msg });
    } catch (cause) {
      const msg = errorMessage(cause, "Không thể kết nối ví Varial.");
      setWalletFeedback({ type: "error", message: msg });
      pushToast({ tone: "destructive", title: "Kết nối ví thất bại", description: msg });
    } finally {
      setConnectingWallet(false);
    }
  }

  async function requestEmailChange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setChangingEmail(true);
    setEmailChangeFeedback(null);
    try {
      await api("auth/email/change", {
        email: fields.get("email"),
        currentPassword: fields.get("password"),
      });
      form.reset();
      const msg =
        "Hãy kiểm tra hộp thư mới để xác nhận. Địa chỉ đăng nhập hiện tại vẫn dùng được cho đến lúc xác nhận.";
      setEmailChangeFeedback({ type: "success", message: msg });
      pushToast({ tone: "emerald", title: "Đã gửi xác nhận đổi email", description: msg });
    } catch (cause) {
      const msg = errorMessage(cause, "Chưa thể đổi email đăng nhập.");
      setEmailChangeFeedback({ type: "error", message: msg });
      pushToast({ tone: "destructive", title: "Đổi email thất bại", description: msg });
    } finally {
      setChangingEmail(false);
    }
  }

  async function requestVerification() {
    setSendingVerification(true);
    setWalletFeedback(null);
    try {
      await api("auth/email/request", {});
      const msg = "Đã yêu cầu gửi liên kết xác minh. Hãy kiểm tra hộp thư.";
      setWalletFeedback({ type: "success", message: msg });
      pushToast({ tone: "emerald", title: "Đã gửi liên kết xác minh", description: msg });
    } catch (cause) {
      const msg = errorMessage(cause, "Chưa thể gửi liên kết xác minh.");
      setWalletFeedback({ type: "error", message: msg });
      pushToast({ tone: "destructive", title: "Gửi xác minh thất bại", description: msg });
    } finally {
      setSendingVerification(false);
    }
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    if (!cleaned) {
      setProfileFeedback({
        type: "error",
        message: "Tên hiển thị không được để trống.",
      });
      return;
    }
    setSavingProfile(true);
    setProfileFeedback(null);
    try {
      await escrowService.updateMe(cleaned);
      await session.load();
      setProfileFeedback({
        type: "success",
        message: "Đã lưu tên hiển thị mới.",
      });
      pushToast({ tone: "emerald", title: "Đã lưu tên hiển thị mới" });
    } catch (err) {
      const msg = errorMessage(err, "Không thể cập nhật thông tin tài khoản.");
      setProfileFeedback({ type: "error", message: msg });
      pushToast({ tone: "destructive", title: "Lưu hồ sơ thất bại", description: msg });
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {user.tradingRestricted && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              Tài khoản đang bị hạn chế tạo, tham gia và ký quỹ giao dịch mới. Bạn vẫn có thể xử lý giao dịch đã ký quỹ và gửi yêu cầu hỗ trợ.
            </span>
            <Link
              href={VPAY_ROUTES.APP_SUPPORT}
              className="inline-flex items-center gap-1 font-semibold underline underline-offset-4"
            >
              Mở hỗ trợ
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {user.email && <IdentityVerificationCard emailVerified={Boolean(user.emailVerified)} />}

      <NotificationPreferencesCard hasEmail={Boolean(user.email)} />

      {user.email && user.emailDeliveryEnabled && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Đổi email đăng nhập</CardTitle>
            <CardDescription>VPay gửi liên kết xác nhận vào hộp thư mới.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <InlineFeedback feedback={emailChangeFeedback} />
            <form className="space-y-3" onSubmit={(event) => void requestEmailChange(event)}>
              <div className="space-y-1">
                <Label htmlFor="profile-new-email">Email mới</Label>
                <Input
                  id="profile-new-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  disabled={changingEmail}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="profile-email-password">Mật khẩu hiện tại</Label>
                <Input
                  id="profile-email-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  disabled={changingEmail}
                  required
                />
              </div>
              <Button type="submit" variant="outline" disabled={changingEmail} className="min-h-9">
                {changingEmail ? "Đang gửi…" : "Gửi liên kết xác nhận"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Wallet & Role Identity */}
      <Card>
        <CardHeader className="border-b border-border pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Wallet className="h-4 w-4 text-vpay-emerald" />
            Tài khoản &amp; Ví Stellar
          </CardTitle>
          <CardDescription>
            Bạn chọn ví khi giao dịch cần ký hoặc nhận tiền giải ngân.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 pt-5 text-sm">
          <InlineFeedback feedback={walletFeedback} />

          {user.email && (
            <div className="rounded-xl border border-border bg-surface-low p-4">
              <div className="text-xs font-semibold text-vpay-muted">Email đăng nhập</div>
              <p className="mt-1 break-all font-medium text-vpay-ink">{user.email}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge variant={user.emailVerified ? "emerald" : "outline"}>
                  {user.emailVerified ? "Đã xác minh" : "Chưa xác minh"}
                </Badge>
                {!user.emailVerified && user.emailDeliveryEnabled && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void requestVerification()}
                    disabled={sendingVerification}
                    className="min-h-9"
                  >
                    {sendingVerification ? "Đang gửi yêu cầu…" : "Gửi lại liên kết xác minh"}
                  </Button>
                )}
              </div>
            </div>
          )}

          <div className="space-y-3 rounded-xl border border-border bg-surface-low p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                Ví &amp; số dư trên Stellar Testnet
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {linkedWallets.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={loadingWallets}
                    onClick={() => void loadWalletBalances()}
                    className="min-h-9"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${loadingWallets ? "animate-spin" : ""}`}
                    />
                    {loadingWallets ? "Đang tải…" : "Làm mới số dư"}
                  </Button>
                )}
                {!user.disabled && (
                  <Button
                    type="button"
                    size="sm"
                    variant={linkedWallets.length === 0 ? "accent" : "outline"}
                    disabled={connectingWallet}
                    onClick={() => void handleConnectWallet()}
                    className="min-h-9"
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
            </div>

            {linkedWallets.map((address) => {
              const detail = walletDetails[address];
              const walletErr = walletErrors[address];
              const hasTrustline = Boolean(
                detail?.usdcTrustlineExists && detail?.usdcTrustlineAuthorized
              );
              const xlmSpendable = BigInt(detail?.xlmSpendableStroops ?? "0");
              const trustlineMinXlm =
                BigInt(detail?.changeTrustReserveStroops ?? "5000000") + 1000n;
              const enoughXlmForTrustline = xlmSpendable >= trustlineMinXlm;
              const isEnablingThis = enablingTrustlineFor === address;

              return (
                <div
                  key={address}
                  className="space-y-2.5 rounded-lg border border-border bg-surface-lowest p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <code className="break-all font-mono-tabular text-xs font-bold text-vpay-ink">
                      {address}
                    </code>
                    <CopyButton value={address} label="Sao chép" size="sm" />
                  </div>

                  {loadingWallets && !detail && !walletErr ? (
                    <p className="text-xs text-vpay-muted">
                      Đang truy vấn số dư USDC &amp; XLM từ Stellar Testnet…
                    </p>
                  ) : walletErr ? (
                    <p className="text-xs text-vpay-danger">{walletErr}</p>
                  ) : detail?.exists === false ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-50/50 px-3 py-2 text-xs">
                      <span className="text-amber-900">
                        Ví chưa được kích hoạt (chưa có XLM) trên Stellar Testnet.
                      </span>
                      <a
                        href={`https://friendbot.stellar.org/?addr=${encodeURIComponent(address)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-vpay-emerald underline"
                      >
                        Nạp XLM miễn phí (Friendbot)
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  ) : detail ? (
                    <div className="space-y-2.5">
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div className="rounded-md border border-border bg-surface-low p-2.5">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                            USDC Testnet
                          </div>
                          <EscrowAmount
                            amount={
                              detail.walletBalanceUsdcMinor ??
                              detail.walletBalanceUsdc ??
                              "0"
                            }
                            asset="USDC"
                            unit={detail.walletBalanceUsdcMinor ? "base" : "decimal"}
                            size="sm"
                            className="mt-1"
                          />
                          {detail.balancesByAsset?.USDC && (
                            <p className="mt-1 font-mono-tabular text-[11px] text-vpay-muted">
                              Khả dụng:{" "}
                              {formatAssetFromBaseUnits(
                                detail.balancesByAsset.USDC.spendableMinor,
                                "USDC",
                                { showUnit: true }
                              )}
                            </p>
                          )}
                        </div>

                        <div className="rounded-md border border-border bg-surface-low p-2.5">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                            XLM (Phí mạng &amp; Dự trữ)
                          </div>
                          <EscrowAmount
                            amount={
                              detail.walletBalanceXlmStroops ??
                              detail.walletBalanceXlm
                            }
                            asset="XLM"
                            unit={detail.walletBalanceXlmStroops ? "base" : "decimal"}
                            size="sm"
                            className="mt-1"
                          />
                          {detail.xlmSpendableStroops && (
                            <p className="mt-1 font-mono-tabular text-[11px] text-vpay-muted">
                              Khả dụng:{" "}
                              {formatAssetFromBaseUnits(
                                detail.xlmSpendableStroops,
                                "XLM",
                                { showUnit: true }
                              )}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={hasTrustline ? "emerald" : "warning"}>
                            {hasTrustline
                              ? "Đã sẵn sàng nhận USDC"
                              : "Chưa bật nhận USDC"}
                          </Badge>
                          {Boolean(
                            detail.wrongIssuerUsdcCount &&
                              detail.wrongIssuerUsdcCount > 0
                          ) && (
                            <span className="font-medium text-vpay-danger">
                              {detail.wrongIssuerUsdcCount} USDC khác đơn vị phát hành
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          {!hasTrustline &&
                            (enoughXlmForTrustline ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="accent"
                                disabled={isEnablingThis || enablingTrustlineFor !== null}
                                onClick={() =>
                                  void handleEnableTrustline(address, detail.usdcIssuer)
                                }
                                className="min-h-9"
                              >
                                {isEnablingThis
                                  ? "Đang mở Varial…"
                                  : "Kích hoạt USDC (0,5 XLM dự trữ)"}
                              </Button>
                            ) : (
                              <a
                                href={`https://friendbot.stellar.org/?addr=${encodeURIComponent(address)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-vpay-emerald underline"
                              >
                                Nạp XLM miễn phí (Friendbot)
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ))}
                          <Link
                            href={VPAY_ROUTES.APP_FINANCE}
                            className="font-semibold text-vpay-emerald hover:underline"
                          >
                            Ví &amp; Biên nhận
                          </Link>
                          <Link
                            href={VPAY_ROUTES.TESTNET}
                            className="font-semibold text-vpay-muted hover:text-vpay-ink hover:underline"
                          >
                            Trợ giúp Testnet
                          </Link>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}

            {linkedWallets.length === 0 && (
              <p className="text-xs text-vpay-muted">
                Chưa có ví nào. Kết nối ví Varial để tạo giao dịch, kích hoạt USDC và nhận giải ngân.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="emerald">Stellar Testnet</Badge>
            {user.admin && <Badge variant="default">Quản trị viên</Badge>}
            {Boolean(user.resolver) && !user.admin && (
              <Badge variant="info">Trọng tài viên</Badge>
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
        <CardContent className="space-y-4 pt-5">
          <InlineFeedback feedback={profileFeedback} />
          <form onSubmit={(e) => void handleSaveProfile(e)} className="max-w-md space-y-4">
            <div className="space-y-2">
              <Label htmlFor="profile-name">Tên hiển thị</Label>
              <Input
                id="profile-name"
                value={name}
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
                disabled={savingProfile}
                required
              />
              <p className="text-[11px] text-vpay-muted">
                Hiển thị cho đối tác khi bạn tạo giao dịch hoặc gửi lời mời.
              </p>
            </div>
            <Button type="submit" variant="accent" disabled={savingProfile} className="min-h-9">
              {savingProfile ? "Đang lưu..." : "Lưu thay đổi"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Security & Support Links */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Shield className="h-4 w-4 text-vpay-emerald" />
              Bảo mật &amp; Phiên đăng nhập
            </CardTitle>
            <CardDescription>
              Đổi mật khẩu, làm mới xác thực và đăng xuất các thiết bị.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <Button asChild variant="outline" className="min-h-9">
              <Link href={VPAY_ROUTES.APP_SECURITY}>
                Mở trang bảo mật
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <HelpCircle className="h-4 w-4 text-vpay-emerald" />
              Hỗ trợ khách hàng
            </CardTitle>
            <CardDescription>
              Gửi yêu cầu hỗ trợ hoặc theo dõi phản hồi từ đội ngũ VPay.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <Button asChild variant="outline" className="min-h-9">
              <Link href={VPAY_ROUTES.APP_SUPPORT}>
                Gửi và theo dõi yêu cầu hỗ trợ
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
