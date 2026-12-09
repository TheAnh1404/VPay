"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { getReceiptActionLabel } from "@/components/features/finance/finance-helpers";
import { useOptionalAccount } from "@/components/live/session";
import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import type { LiveReceipt, LiveWalletOverview } from "@/types/vpay";

export function FinanceOverviewView() {
  const session = useOptionalAccount();
  const user = session?.user;
  const [selectedWallet, setSelectedWallet] = useState<string>();
  const address = selectedWallet ?? user?.address ?? user?.wallets?.[0] ?? undefined;
  const [wallet, setWallet] = useState<LiveWalletOverview | null>(null);
  const [history, setHistory] = useState<LiveReceipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [enablingTrustline, setEnablingTrustline] = useState(false);
  const [connectingWallet, setConnectingWallet] = useState(false);
  const [trustlineMessage, setTrustlineMessage] = useState("");
  const [trustlineError, setTrustlineError] = useState("");

  const [actionFilter, setActionFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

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
        err instanceof Error
          ? err.message
          : "Không thể tải thông tin ví và lịch sử lệnh USDC / XLM."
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

  const handleConnectWallet = async () => {
    if (!session) return;
    setConnectingWallet(true);
    setTrustlineMessage("");
    setTrustlineError("");
    try {
      const prevWallets = user?.wallets ?? (user?.address ? [user.address] : []);
      const connectedAddr = await session.connect();
      setSelectedWallet(connectedAddr);
      if (user?.email && prevWallets.includes(connectedAddr)) {
        setTrustlineMessage(
          `Ví ${truncateMiddle(connectedAddr, 6, 4)} đã được liên kết. Đổi sang tài khoản khác trong Varial nếu muốn thêm ví mới.`
        );
      } else {
        setTrustlineMessage(
          `Đã kết nối ví ${truncateMiddle(connectedAddr, 6, 4)} trên Stellar Testnet.`
        );
      }
    } catch (err) {
      setTrustlineError(
        err instanceof Error ? err.message : "Không thể kết nối ví Varial."
      );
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
      setTrustlineMessage("Đã kích hoạt trustline USDC Circle thành công.");
      await loadFinance(true);
    } catch (err) {
      setTrustlineError(
        err instanceof Error
          ? err.message
          : "Không thể kích hoạt trustline USDC Circle."
      );
    } finally {
      setEnablingTrustline(false);
    }
  };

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
      <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
        <Info className="h-4 w-4 text-vpay-emerald" />
        <AlertTitle className="text-vpay-emerald-deep">
          Non-Custodial Soroban Escrow • Stellar Testnet
        </AlertTitle>
        <AlertDescription className="text-xs text-vpay-muted">
          Số dư hiển thị theo ví bạn chọn. Lịch sử và các khoản ký quỹ được tổng hợp theo tài khoản VPay.
        </AlertDescription>
      </Alert>

      {user && (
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
                    ? "Liên kết thêm ví Varial"
                    : "Đổi / xác thực lại ví"
                  : "Kết nối ví Varial (SEP-53)"}
            </Button>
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
                Kết nối ví Varial (Freighter) để xem số dư XLM / Circle USDC và kích hoạt trustline nhận thanh toán.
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
                Kết nối ví Varial ngay
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {trustlineMessage && !wallet && (
        <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
          <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
            {trustlineMessage}
          </AlertDescription>
        </Alert>
      )}
      {trustlineError && !wallet && (
        <Alert variant="destructive">
          <AlertDescription className="text-xs">{trustlineError}</AlertDescription>
        </Alert>
      )}

      {/* 4 Wallet & Escrow Metric Cards (USDC & XLM strictly separated) */}
      {wallet && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {/* Card 1: Circle USDC Balance & Trustline */}
          <Card className="border-vpay-emerald/30 bg-surface-lowest">
            <CardContent className="flex flex-col justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                  Số dư USDC Circle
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
                    Phát hiện {wallet.wrongIssuerUsdcCount} token USDC khác issuer Circle (không hợp lệ).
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
                          disabled={enablingTrustline}
                          onClick={() => void handleEnableTrustline()}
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
                  : `${wallet.network} • Dùng trả phí giao dịch Soroban`}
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
                    Legacy XLM:{" "}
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
                    Legacy XLM:{" "}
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
                Lịch sử lệnh tài chính on-chain ({filteredHistory.length})
              </CardTitle>
              <CardDescription>
                Bao gồm các lệnh nạp ký quỹ (fund), giải ngân (release), hủy
                (cancel) và phán quyết (decide)
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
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
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo mã giao dịch hoặc Tx Hash Stellar..."
                className="pl-9"
              />
            </div>

            <div className="md:col-span-3">
              <Select value={actionFilter} onValueChange={setActionFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Loại lệnh" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Mọi loại lệnh</SelectItem>
                  <SelectItem value="fund">Nạp ký quỹ (fund)</SelectItem>
                  <SelectItem value="release">Giải ngân (release)</SelectItem>
                  <SelectItem value="cancel">Hủy hoàn tiền (cancel)</SelectItem>
                  <SelectItem value="decide">Phán quyết (decide)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-3">
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger>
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
                description="Các giao dịch nạp ký quỹ hoặc giải ngân USDC / XLM sẽ hiển thị tại đây cùng biên nhận Stellar Testnet."
                actionLabel="Xem giao dịch của bạn"
                actionHref={VPAY_ROUTES.APP_TRANSACTIONS()}
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Loại lệnh</TableHead>
                  <TableHead>Giao dịch</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead>Tx Hash Stellar</TableHead>
                  <TableHead>Thời gian</TableHead>
                  <TableHead className="text-right">Chứng từ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredHistory.map((item) => (
                  <TableRow key={item.hash}>
                    <TableCell className="font-semibold text-vpay-ink">
                      {getReceiptActionLabel(item.action)}
                    </TableCell>
                    <TableCell>
                      {item.deal ? (
                        <Link
                          href={VPAY_ROUTES.APP_TX_DETAIL(item.deal)}
                          className="font-mono-tabular text-xs font-semibold text-vpay-emerald hover:underline"
                        >
                          #{truncateMiddle(item.deal, 7, 5)}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={item.status} />
                    </TableCell>
                    <TableCell>
                      <StellarTxBadge hash={item.hash} label="Tx" />
                    </TableCell>
                    <TableCell className="font-mono-tabular text-xs text-vpay-muted">
                      {formatUnixTimestampVi(item.created)}
                    </TableCell>
                    <TableCell className="text-right">
                      {item.deal && (
                        <div className="inline-flex items-center gap-1">
                          <Button asChild size="sm" variant="outline">
                            <Link href={VPAY_ROUTES.APP_FINANCE_DETAIL(item.deal)}>
                              <Eye className="h-3.5 w-3.5" />
                              Chi tiết
                            </Link>
                          </Button>
                          <Button asChild size="sm" variant="outline">
                            <Link
                              href={VPAY_ROUTES.APP_FINANCE_RECEIPT(item.deal)}
                              title="Biên nhận in"
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                          <Button asChild size="sm" variant="outline">
                            <Link
                              href={VPAY_ROUTES.APP_FINANCE_VERIFY(item.deal)}
                              title="Xác minh Stellar"
                            >
                              <FileCheck2 className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
