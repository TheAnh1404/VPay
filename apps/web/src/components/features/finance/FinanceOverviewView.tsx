"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronRight,
  Eye,
  FileCheck2,
  Info,
  Lock,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { Pagination } from "@/components/shared/Pagination";
import { ResponsiveTable, type ResponsiveTableColumn } from "@/components/shared/ResponsiveTable";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { getReceiptActionLabel } from "@/components/features/finance/finance-helpers";
import { useOptionalAccount } from "@/components/live/session";
import { errorMessage } from "@/lib/errors";
import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { escrowService } from "@/services/escrow.service";
import type { LiveReceipt, LiveWalletOverview } from "@/types/vpay";

const HISTORY_PAGE_SIZE = 20;

export function FinanceOverviewView() {
  const session = useOptionalAccount();
  const user = session?.user;
  const { pushToast } = useToast();
  const [selectedWallet, setSelectedWallet] = useState<string>();
  const address = selectedWallet ?? user?.address ?? user?.wallets?.[0] ?? undefined;
  const [wallet, setWallet] = useState<LiveWalletOverview | null>(null);
  const [history, setHistory] = useState<LiveReceipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [enablingTrustline, setEnablingTrustline] = useState(false);
  const [confirmTrustlineOpen, setConfirmTrustlineOpen] = useState(false);
  const [connectingWallet, setConnectingWallet] = useState(false);
  const [walletMessage, setWalletMessage] = useState("");
  const [walletError, setWalletError] = useState("");
  const [trustlineMessage, setTrustlineMessage] = useState("");
  const [trustlineError, setTrustlineError] = useState("");

  const [actionFilter, setActionFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);

  const loadFinance = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [w, h] = await Promise.all([
        address ? escrowService.getWallet(address) : null,
        escrowService.getWalletHistory(),
      ]);
      setWallet(w);
      setHistory(h);
    } catch (err) {
      setError(
        errorMessage(err, "Không thể tải thông tin ví và lịch sử giao dịch.")
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [address]);

  useEffect(() => {
    void loadFinance(false);
  }, [loadFinance]);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return history.filter((item) => {
      if (actionFilter !== "ALL" && item.action !== actionFilter) return false;
      if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
      if (q) {
        const hay = [item.hash, item.deal ?? "", item.action, item.status]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [history, actionFilter, statusFilter, searchQuery]);

  const pageCount = Math.max(1, Math.ceil(filteredHistory.length / HISTORY_PAGE_SIZE));
  const pagedHistory = useMemo(
    () =>
      filteredHistory.slice(
        (page - 1) * HISTORY_PAGE_SIZE,
        page * HISTORY_PAGE_SIZE
      ),
    [filteredHistory, page]
  );

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  const handleConnectWallet = async () => {
    if (!session) return;
    setConnectingWallet(true);
    setWalletMessage("");
    setWalletError("");
    try {
      const prevWallets = user?.wallets ?? (user?.address ? [user.address] : []);
      const connectedAddr = await session.connect();
      setSelectedWallet(connectedAddr);
      const msg =
        user?.email && prevWallets.includes(connectedAddr)
          ? `Ví ${truncateMiddle(connectedAddr, 6, 4)} đã được liên kết. Đổi sang tài khoản khác trong Varial nếu muốn thêm ví mới.`
          : `Đã kết nối ví ${truncateMiddle(connectedAddr, 6, 4)} thành công.`;
      setWalletMessage(msg);
      pushToast({ title: "Đã kết nối ví", description: msg, tone: "emerald" });
    } catch (err) {
      const msg = errorMessage(err, `Không thể kết nối ${TERMS.VARIAL_WALLET}.`);
      setWalletError(msg);
      pushToast({ title: "Kết nối ví thất bại", description: msg, tone: "destructive" });
    } finally {
      setConnectingWallet(false);
    }
  };

  const handleEnableTrustline = async () => {
    if (!address || !wallet) return;
    setEnablingTrustline(true);
    setTrustlineMessage("");
    setTrustlineError("");
    try {
      await escrowService.enableUsdcTrustline(address, wallet.usdcIssuer);
      const msg = "Đã kích hoạt trustline USDC thành công.";
      setTrustlineMessage(msg);
      setConfirmTrustlineOpen(false);
      pushToast({ title: "Đã bật USDC cho ví", description: msg, tone: "emerald" });
      await loadFinance(true);
    } catch (err) {
      const msg = errorMessage(err, "Không thể kích hoạt trustline USDC.");
      setTrustlineError(msg);
      setConfirmTrustlineOpen(false);
    } finally {
      setEnablingTrustline(false);
    }
  };

  const historyColumns: ResponsiveTableColumn<LiveReceipt>[] = useMemo(
    () => [
      {
        key: "action",
        header: "Loại lệnh",
        className: "font-semibold text-vpay-ink",
        cell: (item) => getReceiptActionLabel(item.action),
      },
      {
        key: "deal",
        header: TERMS.DEAL,
        cell: (item) =>
          item.deal ? (
            <Link
              href={VPAY_ROUTES.APP_TX_DETAIL(item.deal)}
              className="font-mono-tabular text-xs font-semibold text-vpay-emerald hover:underline"
            >
              #{truncateMiddle(item.deal, 7, 5)}
            </Link>
          ) : (
            "—"
          ),
      },
      {
        key: "status",
        header: "Trạng thái",
        cell: (item) => <StatusBadge status={item.status} />,
      },
      {
        key: "hash",
        header: "Mã giao dịch Stellar",
        cell: (item) => <StellarTxBadge hash={item.hash} label="Tx" />,
      },
      {
        key: "created",
        header: "Thời gian",
        className: "font-mono-tabular text-xs text-vpay-muted",
        cell: (item) => formatUnixTimestampVi(item.created),
      },
      {
        key: "docs",
        header: "Chứng từ",
        className: "text-right",
        cell: (item) =>
          item.deal ? (
            <div className="inline-flex items-center gap-1">
              <Button asChild size="sm" variant="outline" className="min-h-9">
                <Link href={VPAY_ROUTES.APP_FINANCE_DETAIL(item.deal)}>
                  <Eye className="h-3.5 w-3.5" />
                  Chi tiết
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="min-h-9 min-w-9 px-2">
                <Link
                  href={VPAY_ROUTES.APP_FINANCE_RECEIPT(item.deal)}
                  title="Biên nhận in"
                  aria-label={`Xem biên nhận in của giao dịch ${truncateMiddle(item.deal, 6, 4)}`}
                >
                  <Printer className="h-3.5 w-3.5" />
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="min-h-9 min-w-9 px-2">
                <Link
                  href={VPAY_ROUTES.APP_FINANCE_VERIFY(item.deal)}
                  title="Xác minh Stellar"
                  aria-label={`Xác minh sổ cái của giao dịch ${truncateMiddle(item.deal, 6, 4)}`}
                >
                  <FileCheck2 className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          ) : null,
      },
    ],
    []
  );

  if (loading) {
    return <StateDisplay variant="loading" />;
  }

  if (error) {
    return (
      <StateDisplay
        variant="error"
        title="Không thể truy vấn ví Stellar Testnet"
        description={error}
        onAction={() => void loadFinance(false)}
        secondaryActionLabel={selectedWallet ? "Chọn ví khác" : undefined}
        onSecondaryAction={selectedWallet ? () => setSelectedWallet(undefined) : undefined}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-vpay-muted">
        <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
          Tổng quan
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="font-semibold text-vpay-ink">Ví &amp; Biên nhận</span>
      </div>

      <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
        <Info className="h-4 w-4 text-vpay-emerald" />
        <AlertTitle className="text-vpay-emerald-deep">
          Ví tự quản (Non-Custodial) • Stellar Testnet
        </AlertTitle>
        <AlertDescription className="text-xs text-vpay-muted">
          Số dư hiển thị theo ví bạn chọn. Lịch sử và các khoản ký quỹ được tổng hợp theo tài khoản VPay.
        </AlertDescription>
      </Alert>

      {user && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {Boolean(user.wallets?.length) ? (
              <Select value={address ?? ""} onValueChange={setSelectedWallet}>
                <SelectTrigger aria-label="Ví để xem số dư" className="w-full max-w-md">
                  <SelectValue placeholder="Chọn ví để xem số dư" />
                </SelectTrigger>
                <SelectContent>
                  {user.wallets?.map((walletAddress) => (
                    <SelectItem key={walletAddress} value={walletAddress}>
                      {truncateMiddle(walletAddress, 10, 8)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div />
            )}

            {!user.disabled && (
              <Button
                type="button"
                size="sm"
                variant={address ? "outline" : "accent"}
                className="min-h-9"
                disabled={connectingWallet}
                onClick={() => void handleConnectWallet()}
              >
                {connectingWallet ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <WalletCards className="h-4 w-4" />
                )}
                {connectingWallet
                  ? "Đang kết nối…"
                  : address
                    ? user.email
                      ? `Liên kết thêm ${TERMS.VARIAL_WALLET}`
                      : `Đổi / xác thực lại ${TERMS.VARIAL_WALLET}`
                    : `Kết nối ${TERMS.VARIAL_WALLET}`}
              </Button>
            )}
          </div>

          {walletMessage && (
            <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
              <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
              <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
                {walletMessage}
              </AlertDescription>
            </Alert>
          )}
          {walletError && (
            <Alert variant="destructive">
              <AlertDescription className="text-xs">{walletError}</AlertDescription>
            </Alert>
          )}
        </div>
      )}

      {!address && user && (
        <Card className="border-amber-500/30 bg-amber-50/40">
          <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-vpay-ink">
                Chưa có ví Stellar nào được liên kết
              </div>
              <p className="text-xs text-vpay-muted">
                Kết nối {TERMS.VARIAL_WALLET} để xem số dư XLM / USDC và kích hoạt nhận thanh toán USDC.
              </p>
            </div>
            {!user.disabled && (
              <Button
                type="button"
                variant="accent"
                disabled={connectingWallet}
                onClick={() => void handleConnectWallet()}
              >
                <WalletCards className="h-4 w-4" />
                Kết nối {TERMS.VARIAL_WALLET} ngay
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* 4 Wallet & Escrow Metric Cards (USDC & XLM strictly separated) */}
      {wallet && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {/* Card 1: USDC Balance & Trustline */}
          <Card className="border-vpay-emerald/30 bg-surface-lowest">
            <CardContent className="flex flex-col justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Số dư USDC
                </span>
                <Wallet className="h-4 w-4 text-vpay-emerald" />
              </div>
              <EscrowAmount
                amount={wallet.walletBalanceUsdcMinor ?? wallet.walletBalanceUsdc ?? "0"}
                asset="USDC"
                unit={wallet.walletBalanceUsdcMinor ? "base" : "decimal"}
                size="lg"
                showNetwork
              />
              <div className="space-y-2">
                {wallet.balancesByAsset?.USDC && (
                  <div className="font-mono-tabular text-[11px] text-vpay-muted">
                    Khả dụng:{" "}
                    {formatAssetFromBaseUnits(
                      wallet.balancesByAsset.USDC.spendableMinor,
                      "USDC",
                      { showUnit: true }
                    )}
                    {wallet.usdcIssuer && ` • Issuer: ${truncateMiddle(wallet.usdcIssuer, 6, 4)}`}
                  </div>
                )}
                <Badge
                  variant={
                    wallet.usdcTrustlineExists && wallet.usdcTrustlineAuthorized
                      ? "emerald"
                      : "warning"
                  }
                  className="w-fit"
                >
                  {wallet.usdcTrustlineExists && wallet.usdcTrustlineAuthorized
                    ? "Trustline USDC đã bật"
                    : "Chưa bật Trustline USDC"}
                </Badge>
                {Boolean(wallet.wrongIssuerUsdcCount && wallet.wrongIssuerUsdcCount > 0) && (
                  <p className="text-[11px] font-medium text-vpay-danger">
                    Phát hiện {wallet.wrongIssuerUsdcCount} token USDC khác issuer đang cấu hình (không hợp lệ).
                  </p>
                )}
                {(!wallet.usdcTrustlineExists ||
                  wallet.usdcTrustlineAuthorized === false) &&
                  address && (
                    <div className="flex flex-wrap items-center gap-2">
                      {BigInt(wallet.xlmSpendableStroops ?? "0") >=
                        BigInt(wallet.changeTrustReserveStroops ?? "5000000") + 1000n ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="accent"
                          className="min-h-9"
                          disabled={enablingTrustline}
                          onClick={() => setConfirmTrustlineOpen(true)}
                        >
                          {enablingTrustline
                            ? "Đang mở Varial..."
                            : "Kích hoạt USDC (+0,5 XLM dự trữ)"}
                        </Button>
                      ) : (
                        <a
                          href={`https://friendbot.stellar.org/?addr=${encodeURIComponent(address)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-semibold text-vpay-emerald underline"
                        >
                          Cần ≥ 0,5 XLM khả dụng — Nạp Friendbot
                        </a>
                      )}
                      <Link href="/testnet" className="text-xs font-semibold text-vpay-emerald underline">
                        Trợ giúp Testnet
                      </Link>
                    </div>
                  )}
                {trustlineMessage && (
                  <p className="text-[11px] font-medium text-vpay-emerald-deep">{trustlineMessage}</p>
                )}
                {trustlineError && (
                  <Alert variant="destructive" className="py-2">
                    <AlertDescription className="text-[11px]">{trustlineError}</AlertDescription>
                  </Alert>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Card 2: XLM Gas & Reserve Balance */}
          <Card>
            <CardContent className="flex flex-col justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  XLM (Phí mạng &amp; Dự trữ)
                </span>
                <Wallet className="h-4 w-4 text-vpay-ink" />
              </div>
              <EscrowAmount
                amount={wallet.walletBalanceXlm}
                asset="XLM"
                unit="decimal"
                size="lg"
              />
              <div className="font-mono-tabular text-[11px] text-vpay-muted">
                {wallet.xlmSpendableStroops
                  ? `Khả dụng: ${formatAssetFromBaseUnits(wallet.xlmSpendableStroops, "XLM", { showUnit: true })} (Dự trữ: ${formatAssetFromBaseUnits(wallet.xlmMinReserveStroops ?? "0", "XLM", { showUnit: true })})`
                  : `${wallet.network} • Dùng trả phí mạng giao dịch`}
              </div>
            </CardContent>
          </Card>

          {/* Card 3: Escrow Locked (Buyer) */}
          <Card>
            <CardContent className="flex flex-col justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Đang khóa ký quỹ (Mua)
                </span>
                <Lock className="h-4 w-4 text-vpay-ink" />
              </div>
              <EscrowAmount
                amount={
                  wallet.balancesByAsset?.USDC?.buyerLockedMinor ??
                  wallet.buyerLockedStroops
                }
                asset={wallet.balancesByAsset?.USDC ? "USDC" : "XLM"}
                size="lg"
                showNetwork
              />
              {wallet.balancesByAsset?.XLM &&
                BigInt(wallet.balancesByAsset.XLM.buyerLockedMinor || "0") > 0n && (
                  <div className="text-[11px] text-vpay-muted">
                    Hệ cũ XLM:{" "}
                    {formatAssetFromBaseUnits(
                      wallet.balancesByAsset.XLM.buyerLockedMinor,
                      "XLM",
                      { showUnit: true }
                    )}
                  </div>
                )}
            </CardContent>
          </Card>

          {/* Card 4: Escrow Expected (Seller) */}
          <Card>
            <CardContent className="flex flex-col justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Dự kiến nhận (Bán)
                </span>
                <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
              </div>
              <EscrowAmount
                amount={
                  wallet.balancesByAsset?.USDC?.sellerExpectedMinor ??
                  wallet.sellerExpectedStroops
                }
                asset={wallet.balancesByAsset?.USDC ? "USDC" : "XLM"}
                size="lg"
                showNetwork
              />
              {wallet.balancesByAsset?.XLM &&
                BigInt(wallet.balancesByAsset.XLM.sellerExpectedMinor || "0") >
                  0n && (
                  <div className="text-[11px] text-vpay-muted">
                    Hệ cũ XLM:{" "}
                    {formatAssetFromBaseUnits(
                      wallet.balancesByAsset.XLM.sellerExpectedMinor,
                      "XLM",
                      { showUnit: true }
                    )}
                  </div>
                )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* History Table */}
      <Card>
        <CardHeader className="space-y-4 border-b border-border pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <CardTitle className="text-base">
                Lịch sử lệnh tài chính ({filteredHistory.length})
              </CardTitle>
              <CardDescription>
                Bao gồm các lệnh nạp ký quỹ, {TERMS.RELEASE.toLowerCase()}, {TERMS.CLAIM.toLowerCase()}, hoàn tiền hủy đơn và phán quyết
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9"
              disabled={refreshing}
              onClick={() => void loadFinance(true)}
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
              Đồng bộ
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative md:col-span-6">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-vpay-muted" />
              <Input
                aria-label="Tìm theo mã giao dịch hoặc mã tham chiếu Stellar"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm theo mã giao dịch hoặc Tx Hash Stellar..."
                className="pl-9"
              />
            </div>

            <div className="md:col-span-3">
              <Select
                value={actionFilter}
                onValueChange={(v) => {
                  setActionFilter(v);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Lọc theo loại lệnh">
                  <SelectValue placeholder="Loại lệnh" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Mọi loại lệnh</SelectItem>
                  <SelectItem value="fund">Nạp ký quỹ</SelectItem>
                  <SelectItem value="release">{TERMS.RELEASE}</SelectItem>
                  <SelectItem value="claim">{TERMS.CLAIM}</SelectItem>
                  <SelectItem value="cancel">{TERMS.REFUND} khi hủy</SelectItem>
                  <SelectItem value="request_cancel">Yêu cầu hủy đơn</SelectItem>
                  <SelectItem value="dispute">Mở {TERMS.DISPUTE.toLowerCase()}</SelectItem>
                  <SelectItem value="assign">Phân công {TERMS.ARBITRATOR}</SelectItem>
                  <SelectItem value="decide">Thực thi phán quyết</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-3">
              <Select
                value={statusFilter}
                onValueChange={(v) => {
                  setStatusFilter(v);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Lọc theo trạng thái lệnh">
                  <SelectValue placeholder="Trạng thái lệnh" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Mọi trạng thái</SelectItem>
                  <SelectItem value="Confirmed">Đã xác nhận</SelectItem>
                  <SelectItem value="Submitted">Chờ Stellar</SelectItem>
                  <SelectItem value="Prepared">Chờ ký ví</SelectItem>
                  <SelectItem value="RecoveryRequired">Cần đối soát</SelectItem>
                  <SelectItem value="Failed">Thất bại</SelectItem>
                  <SelectItem value="Expired">Đã hết hạn</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {filteredHistory.length === 0 ? (
            <div className="p-6">
              <StateDisplay
                variant="empty"
                compact
                title="Chưa có lệnh tài chính nào"
                description="Các giao dịch nạp ký quỹ hoặc giải ngân USDC sẽ hiển thị tại đây cùng biên nhận xác thực."
                actionLabel="Xem giao dịch của bạn"
                actionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
              />
            </div>
          ) : (
            <>
              <div className="p-4 md:p-0">
                <ResponsiveTable
                  rows={pagedHistory}
                  getKey={(item) => item.hash}
                  columns={historyColumns}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-vpay-muted">
                <span>Tổng {filteredHistory.length} lệnh tài chính</span>
                <Pagination page={page} pageCount={pageCount} onPageChange={setPage} className="pt-0" />
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <ConfirmActionDialog
        open={confirmTrustlineOpen}
        onOpenChange={setConfirmTrustlineOpen}
        tone="financial"
        title="Kích hoạt ví nhận USDC"
        description={`Mở ${TERMS.VARIAL_WALLET} để bật trustline nhận USDC trên Stellar Testnet.`}
        confirmLabel="Ký kích hoạt USDC"
        busy={enablingTrustline}
        onConfirm={handleEnableTrustline}
      >
        <div className="space-y-1.5 text-xs">
          <div className="flex justify-between gap-2">
            <span className="text-vpay-muted">Dự trữ hoàn lại trên Stellar</span>
            <span className="font-mono-tabular font-semibold text-vpay-ink">0,5 XLM</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-vpay-muted">Phí mạng ước tính</span>
            <span className="font-mono-tabular font-semibold text-vpay-ink">~0,1 XLM</span>
          </div>
        </div>
      </ConfirmActionDialog>
    </div>
  );
}
