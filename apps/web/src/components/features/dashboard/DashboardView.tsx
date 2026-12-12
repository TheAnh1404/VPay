"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Clock,
  Lock,
  PackageOpen,
  PlusCircle,
  RefreshCw,
  Scale,
  Ticket,
  Wallet,
  WalletCards,
  Loader2,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { inviteToken } from "@/components/live/model";
import { useOptionalAccount } from "@/components/live/session";
import { walletForDeal } from "@/lib/wallet";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  getDealActiveDeadline,
  getDealAsset,
  getDealPrincipalMinor,
  getDealRoleForAddress,
  getDealVndInfo,
  isFinalEscrowPhase,
  needsUserAction,
} from "@/components/features/transactions/transaction-helpers";
import {
  formatRelativeUnixVi,
  formatUnixTimestampVi,
  getUnixCountdownParts,
  truncateMiddle,
} from "@/lib/formatters";
import { safeInternalHref, VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { getNotificationIcon } from "@/components/features/notifications/notification-meta";
import { useOptionalNotifications } from "@/components/features/notifications/NotificationProvider";
import type {
  LiveDealSummary,
  LivePortfolio,
  VPayNotification,
} from "@/types/vpay";

export function DashboardView() {
  const router = useRouter();
  const session = useOptionalAccount();
  const user = session?.user;
  const notifCtx = useOptionalNotifications();

  const [portfolio, setPortfolio] = useState<LivePortfolio | null>(null);
  const [deals, setDeals] = useState<LiveDealSummary[]>([]);
  const [notifications, setNotifications] = useState<VPayNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const [inviteInput, setInviteInput] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [connectingWallet, setConnectingWallet] = useState(false);
  const [walletBannerMsg, setWalletBannerMsg] = useState("");
  const [walletBannerErr, setWalletBannerErr] = useState("");

  const hasLinkedWallet = Boolean(
    user?.address || (user?.wallets && user.wallets.length > 0)
  );

  const loadData = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");

    try {
      const [dash, dealList, inbox] = await Promise.all([
        escrowService.getDashboard(),
        escrowService.listDeals({ limit: 8 }),
        escrowService.getNotificationInbox({ limit: 5 }),
      ]);
      setPortfolio(dash);
      setDeals(dealList);
      setNotifications(inbox.items);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tải dữ liệu bảng điều khiển."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const urgentDeals = useMemo(() => {
    return deals
      .filter((d) => needsUserAction(d, walletForDeal(user, d)).urgent)
      .slice(0, 3);
  }, [deals, user]);

  const handleConnectWallet = async () => {
    if (!session) return;
    setConnectingWallet(true);
    setWalletBannerMsg("");
    setWalletBannerErr("");
    try {
      const addr = await session.connect();
      setWalletBannerMsg(
        `Đã kết nối ví ${truncateMiddle(addr, 6, 4)} với tài khoản của bạn.`
      );
      await loadData(true);
    } catch (err) {
      setWalletBannerErr(
        err instanceof Error ? err.message : "Không thể kết nối ví Varial."
      );
    } finally {
      setConnectingWallet(false);
    }
  };

  const handleJoinInvite = (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError("");
    try {
      const token = inviteToken(inviteInput);
      router.push(VPAY_ROUTES.JOIN_INVITE(token));
    } catch (err) {
      setInviteError(
        err instanceof Error ? err.message : "Mã mời hoặc liên kết không hợp lệ."
      );
    }
  };

  if (loading) {
    return <StateDisplay variant="loading" />;
  }

  if (error) {
    return (
      <StateDisplay
        variant="error"
        title="Không thể tải tổng quan tài khoản"
        description={error}
        onAction={() => void loadData(false)}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Hero Banner */}
      <Card className="relative overflow-hidden border-border bg-surface-lowest">
        <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-vpay-lime/25 blur-3xl" />
        <CardContent className="relative z-10 p-6 sm:p-7">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="emerald" className="gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-vpay-emerald" />
                  Stellar Testnet • USDC &amp; Soroban Escrow
                </Badge>
                {user?.address && (
                  <Badge variant="outline" className="font-mono-tabular">
                    {truncateMiddle(user.address, 6, 5)}
                  </Badge>
                )}
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
                Xin chào, {user?.name || "Thành viên VPay"}
              </h2>
              <p className="max-w-2xl text-sm text-vpay-muted">
                Theo dõi số dư USDC / XLM đang khóa theo từng tài sản trên hợp đồng
                Soroban, đơn hàng cần hành động và thông báo đối soát theo thời gian thực.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {user && !hasLinkedWallet && !user.disabled && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleConnectWallet()}
                  disabled={connectingWallet}
                >
                  {connectingWallet ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <WalletCards className="h-4 w-4 text-vpay-emerald" />
                  )}
                  {connectingWallet ? "Đang kết nối…" : "Kết nối ví Varial"}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => void loadData(true)}
                disabled={refreshing}
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                />
                Làm mới
              </Button>
              <Button asChild variant="accent" size="lg">
                <Link href={VPAY_ROUTES.APP_TX_NEW}>
                  <PlusCircle className="h-4 w-4" />
                  Tạo giao dịch mới
                </Link>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {walletBannerMsg && (
        <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
          <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
            {walletBannerMsg}
          </AlertDescription>
        </Alert>
      )}
      {walletBannerErr && (
        <Alert variant="destructive">
          <AlertDescription className="text-xs">{walletBannerErr}</AlertDescription>
        </Alert>
      )}

      {user && !hasLinkedWallet && !user.disabled && (
        <Card className="border-amber-500/30 bg-amber-50/40">
          <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-vpay-ink">
                <WalletCards className="h-4 w-4 text-amber-700" />
                Tài khoản chưa liên kết ví Stellar
              </div>
              <p className="text-xs text-vpay-muted">
                Kết nối ví Varial (Freighter) để tạo giao dịch, bật trustline USDC và ký xác nhận trên Stellar Testnet.
              </p>
            </div>
            <Button
              type="button"
              variant="accent"
              disabled={connectingWallet}
              onClick={() => void handleConnectWallet()}
            >
              {connectingWallet ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <WalletCards className="h-4 w-4" />
              )}
              Kết nối ví Varial ngay
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Portfolio Metrics (strictly separated per asset) */}
      {portfolio && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {(() => {
            const usdcTotals = portfolio.totalsByAsset?.USDC;
            const xlmTotals = portfolio.totalsByAsset?.XLM;
            const showLegacyXlm =
              xlmTotals &&
              (BigInt(xlmTotals.buyerLockedMinor || "0") > 0n ||
                BigInt(xlmTotals.sellerExpectedMinor || "0") > 0n);
            return (
              <>
                <Card className="border-vpay-emerald/30 bg-vpay-emerald/[0.03]">
                  <CardContent className="flex flex-col justify-between gap-3 p-5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                        Đang ký quỹ (Mua)
                      </span>
                      <Lock className="h-4 w-4 text-vpay-emerald" />
                    </div>
                    <EscrowAmount
                      amount={
                        usdcTotals?.buyerLockedMinor ??
                        portfolio.buyerLockedStroops
                      }
                      asset={usdcTotals ? "USDC" : "XLM"}
                      size="lg"
                      showNetwork
                    />
                    {showLegacyXlm && usdcTotals && (
                      <div className="text-[11px] text-vpay-muted">
                        Legacy:{" "}
                        <EscrowAmount
                          amount={xlmTotals.buyerLockedMinor}
                          asset="XLM"
                          size="sm"
                        />
                      </div>
                    )}
                    <div className="text-xs text-vpay-muted">
                      <strong className="text-vpay-ink">{portfolio.buying}</strong>{" "}
                      giao dịch ở vai trò Người mua
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="flex flex-col justify-between gap-3 p-5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                        Dự kiến nhận (Bán)
                      </span>
                      <Wallet className="h-4 w-4 text-vpay-ink" />
                    </div>
                    <EscrowAmount
                      amount={
                        usdcTotals?.sellerExpectedMinor ??
                        portfolio.sellerExpectedStroops
                      }
                      asset={usdcTotals ? "USDC" : "XLM"}
                      size="lg"
                      showNetwork
                    />
                    {showLegacyXlm && usdcTotals && (
                      <div className="text-[11px] text-vpay-muted">
                        Legacy:{" "}
                        <EscrowAmount
                          amount={xlmTotals.sellerExpectedMinor}
                          asset="XLM"
                          size="sm"
                        />
                      </div>
                    )}
                    <div className="text-xs text-vpay-muted">
                      <strong className="text-vpay-ink">{portfolio.selling}</strong>{" "}
                      giao dịch ở vai trò Người bán
                    </div>
                  </CardContent>
                </Card>
              </>
            );
          })()}

          <Card>
            <CardContent className="flex flex-col justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Giao dịch đang hoạt động
                </span>
                <PackageOpen className="h-4 w-4 text-vpay-ink" />
              </div>
              <div className="font-mono-tabular text-3xl font-bold text-vpay-ink">
                {portfolio.active}
              </div>
              <Link
                href={VPAY_ROUTES.APP_TRANSACTIONS()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-vpay-emerald hover:underline"
              >
                Quản lý tất cả giao dịch
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-col justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Hồ sơ khiếu nại / phân xử
                </span>
                <Scale className="h-4 w-4 text-vpay-danger" />
              </div>
              <div className="font-mono-tabular text-3xl font-bold text-vpay-danger">
                {portfolio.disputes}
              </div>
              <Link
                href={VPAY_ROUTES.APP_DISPUTES}
                className="inline-flex items-center gap-1 text-xs font-semibold text-vpay-ink hover:underline"
              >
                Mở trung tâm khiếu nại
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Action-Needed Cards */}
      {urgentDeals.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-vpay-ink">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Cần thao tác của bạn ({urgentDeals.length})
            </h3>
            <Link
              href={VPAY_ROUTES.APP_TRANSACTIONS()}
              className="text-xs font-semibold text-vpay-emerald hover:underline"
            >
              Xem tất cả →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {urgentDeals.map((deal) => {
              const action = needsUserAction(deal, walletForDeal(user, deal));
              const deadline = getDealActiveDeadline(deal);
              const countdown =
                deadline && !isFinalEscrowPhase(deal.phase)
                  ? getUnixCountdownParts(deadline)
                  : null;
              return (
                <Card
                  key={deal.id}
                  className="border-amber-500/35 bg-amber-50/30 shadow-card"
                >
                  <CardContent className="flex h-full flex-col justify-between gap-4 p-5">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <StatusBadge status={deal.phase} />
                        <span className="font-mono-tabular text-xs font-semibold text-vpay-muted">
                          {truncateMiddle(deal.id, 6, 4)}
                        </span>
                      </div>
                      <h4 className="line-clamp-1 text-base font-bold text-vpay-ink">
                        {deal.terms.title}
                      </h4>
                      <p className="text-xs font-medium text-vpay-ink">
                        {action.label}
                      </p>
                    </div>

                    <div className="space-y-3 border-t border-border/70 pt-3">
                      <div className="flex items-center justify-between">
                        <EscrowAmount
                          amount={getDealPrincipalMinor(deal)}
                          asset={getDealAsset(deal)}
                          vndAmount={getDealVndInfo(deal).vndAmount}
                          vndLabelMode={getDealVndInfo(deal).mode}
                          size="sm"
                        />
                        {countdown && (
                          <span className="inline-flex items-center gap-1 font-mono-tabular text-xs font-semibold text-amber-800">
                            <Clock className="h-3.5 w-3.5" />
                            {countdown.expired ? "Đã đến hạn" : countdown.label}
                          </span>
                        )}
                      </div>
                      <Button
                        asChild
                        variant="accent"
                        size="sm"
                        className="w-full"
                      >
                        <Link href={action.href}>
                          {action.ctaLabel}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Content Grid: Recent Deals + Right Rail (Invite Entry & Notifications) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Recent Deals Table */}
        <Card className="lg:col-span-8">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-4">
            <div>
              <CardTitle className="text-base">
                Giao dịch gần đây (8 mới nhất)
              </CardTitle>
              <CardDescription>
                Cập nhật trực tiếp từ sổ cái giao dịch Soroban
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href={VPAY_ROUTES.APP_TRANSACTIONS()}>
                Xem tất cả
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {deals.length === 0 ? (
              <div className="p-6">
                <StateDisplay
                  variant="empty"
                  compact
                  title="Bạn chưa có giao dịch ký quỹ nào"
                  description="Tạo giao dịch bán hàng mới hoặc dán liên kết mời từ người bán để bắt đầu ký quỹ USDC / XLM trên Stellar Testnet."
                  actionLabel="Tạo giao dịch mới"
                  actionHref={VPAY_ROUTES.APP_TX_NEW}
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Giao dịch</TableHead>
                    <TableHead>Vai trò</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead className="text-right">Giá trị</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {deals.map((deal) => {
                    const role = getDealRoleForAddress(deal, walletForDeal(user, deal));
                    const action = needsUserAction(deal, walletForDeal(user, deal));
                    return (
                      <TableRow key={deal.id}>
                        <TableCell>
                          <Link
                            href={VPAY_ROUTES.APP_TX_DETAIL(deal.id)}
                            className="block space-y-0.5 hover:underline"
                          >
                            <div className="font-semibold text-vpay-ink">
                              {deal.terms.title}
                            </div>
                            <div className="font-mono-tabular text-[11px] text-vpay-muted">
                              {truncateMiddle(deal.id, 7, 5)} •{" "}
                              {formatUnixTimestampVi(deal.created)}
                            </div>
                          </Link>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={role === "SELLER" ? "secondary" : "info"}
                            className="gap-1 text-[11px]"
                          >
                            {role === "SELLER" ? (
                              <ArrowUpRight className="h-3 w-3" />
                            ) : (
                              <ArrowDownLeft className="h-3 w-3" />
                            )}
                            {role === "SELLER"
                              ? "Bạn bán"
                              : role === "BUYER"
                                ? "Bạn mua"
                                : "Liên quan"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={deal.phase} />
                        </TableCell>
                        <TableCell className="text-right">
                          <EscrowAmount
                            amount={getDealPrincipalMinor(deal)}
                            asset={getDealAsset(deal)}
                            vndAmount={getDealVndInfo(deal).vndAmount}
                            vndLabelMode={getDealVndInfo(deal).mode}
                            size="sm"
                            className="items-end"
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            asChild
                            size="sm"
                            variant={action.urgent ? "accent" : "outline"}
                          >
                            <Link href={action.href}>{action.ctaLabel}</Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* Right Rail: Join Invite + Notifications */}
        <div className="space-y-6 lg:col-span-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Ticket className="h-4 w-4 text-vpay-emerald" />
                Tham gia bằng mã mời
              </CardTitle>
              <CardDescription>
                Dán mã mời 64 ký tự hoặc liên kết{" "}
                <code className="rounded bg-surface-container px-1 py-0.5 font-mono-tabular text-vpay-ink">
                  /join/...
                </code>{" "}
                do người bán gửi
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleJoinInvite} className="space-y-3">
                <Input
                  value={inviteInput}
                  onChange={(e) => {
                    setInviteInput(e.target.value);
                    setInviteError("");
                  }}
                  placeholder="Dán mã mời hoặc URL /join/..."
                  className="font-mono-tabular text-xs"
                  required
                />
                {inviteError && (
                  <Alert variant="destructive" className="py-2">
                    <AlertTitle className="text-xs">Lỗi mã mời</AlertTitle>
                    <AlertDescription className="text-xs">
                      {inviteError}
                    </AlertDescription>
                  </Alert>
                )}
                <Button type="submit" variant="default" className="w-full">
                  Xem thỏa thuận giao dịch
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bell className="h-4 w-4 text-vpay-ink" />
                Thông báo gần đây
                {(notifCtx?.unreadCount ?? 0) > 0 && (
                  <Badge variant="emerald" className="font-mono-tabular text-[10px]">
                    {notifCtx?.unreadCount} mới
                  </Badge>
                )}
              </CardTitle>
              <Link
                href={VPAY_ROUTES.APP_NOTIFICATIONS}
                className="text-xs font-semibold text-vpay-emerald hover:underline"
              >
                Tất cả →
              </Link>
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              {(notifCtx?.recent.length ? notifCtx.recent.slice(0, 5) : notifications).length === 0 ? (
                <p className="text-xs text-vpay-muted">
                  Chưa có thông báo hoạt động mới.
                </p>
              ) : (
                (notifCtx?.recent.length ? notifCtx.recent.slice(0, 5) : notifications).map((item) => {
                  const { icon: Icon, iconBgClass } = getNotificationIcon(item.category, item.kind);
                  return (
                    <Link
                      key={item.id}
                      href={safeInternalHref(item.href, VPAY_ROUTES.APP_NOTIFICATIONS)}
                      onClick={() => {
                        if (!item.read) {
                          setNotifications((prev) =>
                            prev.map((n) => (n.id === item.id ? { ...n, read: true } : n))
                          );
                          void notifCtx?.markRead(item.id);
                        }
                      }}
                      className={`block rounded-lg border p-3 text-xs transition-colors hover:bg-surface-low ${
                        !item.read
                          ? "border-vpay-emerald/30 bg-surface-low/60"
                          : "border-border bg-surface-low/30"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${iconBgClass}`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-bold text-vpay-ink">
                              {item.title}
                            </span>
                            {!item.read && (
                              <span className="h-2 w-2 shrink-0 rounded-full bg-vpay-emerald" />
                            )}
                          </div>
                          <p className="mt-1 line-clamp-2 text-vpay-muted">
                            {item.message}
                          </p>
                          <div className="mt-1.5 font-mono-tabular text-[10px] text-vpay-muted">
                            {formatRelativeUnixVi(item.createdAt)}
                          </div>
                        </div>
                      </div>
                    </Link>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
