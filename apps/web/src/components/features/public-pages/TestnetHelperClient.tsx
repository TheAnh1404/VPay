"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Coins,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  WalletCards,
  XCircle,
} from "lucide-react";
import { PublicFrame } from "@/components/live/public";
import { useSession } from "@/components/live/session";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { CopyButton } from "@/components/features/checkout/CopyButton";
import {
  classifyWeb3Error,
  type Web3ErrorGuidance,
} from "@/components/features/transactions/transaction-helpers";
import { formatAssetFromBaseUnits, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { stellarService } from "@/services/stellar.service";
import type { LivePolicy, LiveWalletOverview } from "@/types/vpay";

export function TestnetHelperClient() {
  const session = useSession();
  const user = session.user;
  const [selectedWallet, setSelectedWallet] = useState<string | undefined>();
  const activeAddress = selectedWallet ?? user?.address ?? user?.wallets?.[0] ?? undefined;

  const [policy, setPolicy] = useState<LivePolicy | null>(null);
  const [wallet, setWallet] = useState<LiveWalletOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [enablingTrustline, setEnablingTrustline] = useState(false);
  const [notice, setNotice] = useState("");
  const [errorGuidance, setErrorGuidance] = useState<Web3ErrorGuidance | null>(null);

  const loadInfo = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const [p, w] = await Promise.all([
          escrowService.getPolicy().catch(() => null),
          activeAddress ? escrowService.getWallet(activeAddress).catch(() => null) : null,
        ]);
        setPolicy(p);
        setWallet(w);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeAddress]
  );

  useEffect(() => {
    void loadInfo(false);
  }, [loadInfo]);

  const handleConnect = async () => {
    setErrorGuidance(null);
    setNotice("");
    setConnecting(true);
    try {
      const addr = await session.connect();
      setSelectedWallet(addr);
      setNotice(`Đã liên kết ví Varial ${truncateMiddle(addr, 6, 4)}.`);
    } catch (err) {
      setErrorGuidance(classifyWeb3Error(err, "Không thể kết nối ví Varial."));
    } finally {
      setConnecting(false);
    }
  };

  const handleEnableTrustline = async () => {
    if (!activeAddress) return;
    setErrorGuidance(null);
    setNotice("");
    setEnablingTrustline(true);
    try {
      await escrowService.enableUsdcTrustline(
        activeAddress,
        wallet?.usdcIssuer || policy?.usdcIssuer
      );
      setNotice("Đã kích hoạt trustline Circle USDC trên Stellar Testnet thành công.");
      await loadInfo(true);
    } catch (err) {
      setErrorGuidance(
        classifyWeb3Error(err, "Không thể kích hoạt trustline Circle USDC.")
      );
    } finally {
      setEnablingTrustline(false);
    }
  };

  const usdcContract = policy?.contracts?.find(
    (c) => c.assetCode === "USDC" && c.status === "active"
  );
  const usdcIssuer = wallet?.usdcIssuer || policy?.usdcIssuer || usdcContract?.issuer || "";
  const usdcSac = policy?.usdcTokenContract || usdcContract?.tokenContractId || "";
  const escrowContractId = usdcContract?.contractId || policy?.activeContractId || "";
  const hasTrustline = Boolean(wallet?.usdcTrustlineExists && wallet?.usdcTrustlineAuthorized);
  const xlmSpendable = BigInt(wallet?.xlmSpendableStroops ?? "0");
  const trustlineMinXlm = BigInt(wallet?.changeTrustReserveStroops ?? "5000000") + 1000n;
  const enoughXlmForTrustline = hasTrustline || xlmSpendable >= trustlineMinXlm;

  return (
    <PublicFrame>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-center">
          <div className="space-y-1.5">
            <Badge variant="emerald">
              <ShieldCheck className="h-3.5 w-3.5" />
              Stellar Testnet • Circle USDC Preflight
            </Badge>
            <h1 className="text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
              Trợ giúp &amp; Chuẩn bị ví USDC trên Stellar Testnet
            </h1>
            <p className="max-w-2xl text-sm text-vpay-muted">
              Kiểm tra cấu hình hợp đồng Soroban USDC, nhận XLM Testnet (Friendbot), kích hoạt
              trustline Circle USDC và nhận USDC thử nghiệm trước khi tạo hoặc ký quỹ giao dịch.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading || refreshing}
            onClick={() => void loadInfo(true)}
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Làm mới
          </Button>
        </div>

        {notice && (
          <Alert variant="emerald">
            <CheckCircle2 className="h-4 w-4" />
            <AlertDescription className="text-xs">{notice}</AlertDescription>
          </Alert>
        )}

        {errorGuidance && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>{errorGuidance.title}</AlertTitle>
            <AlertDescription className="text-xs">{errorGuidance.message}</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Wallet Preflight & 1-Click Trustline */}
          <div className="space-y-6 lg:col-span-7">
            <Card>
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <WalletCards className="h-4 w-4 text-vpay-emerald" />
                  1. Kiểm tra ví Varial &amp; Trustline Circle USDC
                </CardTitle>
                <CardDescription>
                  Cần tối thiểu 1 XLM kích hoạt tài khoản + 0,5 XLM dự trữ cho trustline Circle USDC và phí mạng Soroban.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 pt-5 text-xs">
                {!user ? (
                  <div className="space-y-3 rounded-xl border border-border bg-surface-low p-4">
                    <p className="text-sm font-medium text-vpay-ink">
                      Đăng nhập hoặc kết nối ví Varial để kiểm tra số dư XLM và trustline USDC.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="accent" disabled={connecting} onClick={() => void handleConnect()}>
                        {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <WalletCards className="h-4 w-4" />}
                        Kết nối Varial (SEP-53)
                      </Button>
                      <Button asChild variant="outline">
                        <Link href={VPAY_ROUTES.LOGIN}>Đăng nhập bằng Email</Link>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {Boolean(user.wallets?.length) && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Select value={activeAddress ?? ""} onValueChange={setSelectedWallet}>
                          <SelectTrigger className="max-w-md font-mono-tabular text-xs">
                            <SelectValue placeholder="Chọn ví để kiểm tra" />
                          </SelectTrigger>
                          <SelectContent>
                            {user.wallets?.map((addr) => (
                              <SelectItem key={addr} value={addr} className="font-mono-tabular text-xs">
                                {truncateMiddle(addr, 10, 8)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {user.email && (
                          <Button type="button" size="sm" variant="outline" disabled={connecting} onClick={() => void handleConnect()}>
                            Thêm ví Varial
                          </Button>
                        )}
                      </div>
                    )}

                    {!activeAddress ? (
                      <div className="space-y-3 rounded-xl border border-border bg-surface-low p-4">
                        <p className="text-sm text-vpay-muted">
                          Tài khoản của bạn chưa liên kết ví Varial nào.
                        </p>
                        <Button type="button" variant="accent" disabled={connecting} onClick={() => void handleConnect()}>
                          <WalletCards className="h-4 w-4" />
                          Kết nối ví Varial ngay
                        </Button>
                      </div>
                    ) : wallet ? (
                      <div className="space-y-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="rounded-xl border border-border bg-surface-low p-3.5">
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                              Số dư Circle USDC
                            </div>
                            <EscrowAmount
                              amount={wallet.walletBalanceUsdcMinor ?? wallet.walletBalanceUsdc ?? "0"}
                              asset="USDC"
                              unit={wallet.walletBalanceUsdcMinor ? "base" : "decimal"}
                              size="lg"
                              className="mt-1"
                            />
                            {wallet.balancesByAsset?.USDC && (
                              <p className="mt-1 font-mono-tabular text-[11px] text-vpay-muted">
                                Khả dụng:{" "}
                                {formatAssetFromBaseUnits(wallet.balancesByAsset.USDC.spendableMinor, "USDC", { showUnit: true })}
                              </p>
                            )}
                          </div>

                          <div className="rounded-xl border border-border bg-surface-low p-3.5">
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
                              Số dư XLM (Gas &amp; Dự trữ)
                            </div>
                            <EscrowAmount
                              amount={wallet.walletBalanceXlmStroops ?? wallet.walletBalanceXlm}
                              asset="XLM"
                              unit={wallet.walletBalanceXlmStroops ? "base" : "decimal"}
                              size="lg"
                              className="mt-1"
                            />
                            {wallet.xlmSpendableStroops && (
                              <p className="mt-1 font-mono-tabular text-[11px] text-vpay-muted">
                                Khả dụng:{" "}
                                {formatAssetFromBaseUnits(wallet.xlmSpendableStroops, "XLM", { showUnit: true })}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3.5">
                          <div className="flex items-center gap-2">
                            {hasTrustline ? (
                              <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                            ) : (
                              <XCircle className="h-4 w-4 text-vpay-danger" />
                            )}
                            <div>
                              <div className="font-semibold text-vpay-ink">
                                {hasTrustline
                                  ? "Trustline Circle USDC đã kích hoạt"
                                  : "Ví chưa kích hoạt trustline Circle USDC"}
                              </div>
                              <div className="text-[11px] text-vpay-muted">
                                Ví: <code className="font-mono-tabular">{truncateMiddle(activeAddress, 8, 6)}</code>
                                {Boolean(wallet.wrongIssuerUsdcCount && wallet.wrongIssuerUsdcCount > 0) &&
                                  ` • Cảnh báo: có ${wallet.wrongIssuerUsdcCount} USDC khác issuer`}
                              </div>
                            </div>
                          </div>

                          {!hasTrustline && (
                            <Button
                              type="button"
                              size="sm"
                              variant="accent"
                              disabled={enablingTrustline || !enoughXlmForTrustline}
                              onClick={() => void handleEnableTrustline()}
                            >
                              {enablingTrustline ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                "Kích hoạt USDC (+0,5 XLM dự trữ)"
                              )}
                            </Button>
                          )}
                        </div>

                        {!enoughXlmForTrustline && (
                          <Alert variant="warning">
                            <AlertCircle className="h-4 w-4" />
                            <AlertTitle>Cần nạp XLM Testnet trước khi bật trustline</AlertTitle>
                            <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span>
                                Ví cần ít nhất 0,5 XLM khả dụng để mở trustline Circle USDC và trả phí mạng.
                              </span>
                              <a
                                href={`https://friendbot.stellar.org/?addr=${encodeURIComponent(activeAddress)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-vpay-emerald underline"
                              >
                                Nạp XLM via Friendbot
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </AlertDescription>
                          </Alert>
                        )}
                      </div>
                    ) : (
                      <p className="text-vpay-muted">Đang tải trạng thái ví trên Horizon Testnet...</p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Faucet Steps */}
            <Card>
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Coins className="h-4 w-4 text-vpay-emerald" />
                  2. Nhận XLM &amp; Circle USDC thử nghiệm
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pt-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-low p-3.5">
                  <div>
                    <div className="font-semibold text-vpay-ink">Bước A: Nhận XLM Testnet (Friendbot)</div>
                    <div className="text-vpay-muted">Dùng để kích hoạt ví, giữ dự trữ 0,5 XLM/trustline và trả phí gas Soroban.</div>
                  </div>
                  <Button variant="outline" size="sm" asChild>
                    <a
                      href={
                        activeAddress
                          ? `https://friendbot.stellar.org/?addr=${encodeURIComponent(activeAddress)}`
                          : "https://laboratory.stellar.org/#account-creator?network=test"
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Mở Friendbot
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </Button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-low p-3.5">
                  <div>
                    <div className="font-semibold text-vpay-ink">Bước B: Nhận Circle Testnet USDC</div>
                    <div className="text-vpay-muted">Chọn mạng Stellar Testnet trên Circle Faucet và dán địa chỉ ví của bạn.</div>
                  </div>
                  <Button variant="outline" size="sm" asChild>
                    <a
                      href="https://faucet.circle.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Circle USDC Faucet
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Right: Contract Registry & Quick Navigation */}
          <div className="space-y-6 lg:col-span-5">
            <Card>
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="text-base">Cấu hình Stellar Testnet &amp; SAC</CardTitle>
                <CardDescription>
                  Đồng bộ trực tiếp từ <code className="font-mono-tabular">/api/v1/policy</code>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 pt-4 text-xs">
                <div className="flex justify-between">
                  <span className="text-vpay-muted">Mạng lưới</span>
                  <span className="font-mono-tabular font-semibold text-vpay-ink">
                    {policy?.network ?? "TESTNET"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-vpay-muted">Trạng thái USDC</span>
                  <Badge variant={usdcContract || policy?.usdcActive ? "emerald" : "warning"}>
                    {usdcContract || policy?.usdcActive ? "Đang hoạt động" : "Chưa bật"}
                  </Badge>
                </div>
                {policy?.registryError && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle className="text-xs">Lỗi cấu hình registry hợp đồng</AlertTitle>
                    <AlertDescription className="text-[11px]">
                      {policy.registryError}
                    </AlertDescription>
                  </Alert>
                )}
                {!policy && !loading && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle className="text-xs">Không kết nối được API chính sách</AlertTitle>
                    <AlertDescription className="text-[11px]">
                      Kiểm tra lại máy chủ backend (<code className="font-mono-tabular">/api/v1/policy</code>) đang chạy trên cổng cấu hình.
                    </AlertDescription>
                  </Alert>
                )}
                {policy && !usdcContract && !policy.usdcActive && !policy.registryError && (
                  <Alert variant="warning">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle className="text-xs">
                      Chưa kích hoạt hợp đồng Soroban USDC trên máy chủ
                    </AlertTitle>
                    <AlertDescription className="mt-1 space-y-1.5 text-[11px]">
                      <p>
                        Hệ thống cần biến môi trường hợp đồng trong{" "}
                        <code className="font-mono-tabular">apps/api/.env.local</code> trước khi tạo giao dịch mới:
                      </p>
                      <ul className="list-disc space-y-0.5 pl-4 font-mono-tabular">
                        <li>
                          SOROBAN_ESCROW_CONTRACT_ID_USDC:{" "}
                          {policy.readiness?.hasUsdcContract ? "Đã cấu hình" : "Chưa có"}
                        </li>
                        <li>
                          VPAY_ADMIN_ADDRESS:{" "}
                          {policy.readiness?.hasAdminAddress ? "Đã cấu hình" : "Chưa có"}
                        </li>
                        <li>
                          VPAY_COORDINATOR_SECRET:{" "}
                          {policy.readiness?.hasCoordinatorSigner ? "Đã cấu hình" : "Chưa có"}
                        </li>
                      </ul>
                      <p>
                        Chạy{" "}
                        <code className="font-mono-tabular">
                          npm --workspace=apps/api run deploy:usdc:testnet -- --check
                        </code>{" "}
                        để kiểm tra điều kiện triển khai contract Testnet.
                      </p>
                    </AlertDescription>
                  </Alert>
                )}
                {usdcIssuer && (
                  <div className="space-y-1 rounded-lg bg-surface-low p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-vpay-muted">Circle Testnet USDC Issuer</span>
                      <CopyButton value={usdcIssuer} label="Sao chép" size="sm" />
                    </div>
                    <code className="block break-all font-mono-tabular text-[11px] text-vpay-ink">
                      {usdcIssuer}
                    </code>
                  </div>
                )}
                {usdcSac && (
                  <div className="space-y-1 rounded-lg bg-surface-low p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-vpay-muted">USDC SAC Token Contract</span>
                      <CopyButton value={usdcSac} label="Sao chép" size="sm" />
                    </div>
                    <code className="block break-all font-mono-tabular text-[11px] text-vpay-ink">
                      {usdcSac}
                    </code>
                  </div>
                )}
                {escrowContractId && (
                  <div className="space-y-1 rounded-lg bg-surface-low p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-vpay-muted">Soroban USDC Escrow Contract</span>
                      <a
                        href={stellarService.getExplorerContractUrl(escrowContractId, policy?.network ?? "TESTNET")}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-vpay-emerald hover:underline"
                      >
                        Explorer <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <code className="block break-all font-mono-tabular text-[11px] text-vpay-ink">
                      {escrowContractId}
                    </code>
                  </div>
                )}
                {policy?.fx && (
                  <div className="rounded-lg border border-border p-2.5 text-[11px] text-vpay-muted">
                    FX VND → USDC: TTL {policy.fx.quoteTtlSeconds}s • Spread{" "}
                    {(policy.fx.spreadBps / 100).toFixed(2)}% • Max slippage{" "}
                    {(policy.fx.maxSlippageBps / 100).toFixed(2)}%
                    {policy.fx.vndPerUsdc ? ` • 1 USDC ≈ ${policy.fx.vndPerUsdc} ₫` : ""}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Bắt đầu giao dịch Testnet</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                <Button variant="accent" className="w-full" asChild>
                  <Link href={VPAY_ROUTES.APP_TX_NEW}>
                    Tạo giao dịch ký quỹ USDC mới
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button variant="outline" className="w-full" asChild>
                  <Link href={VPAY_ROUTES.JOIN_ROOT}>
                    Tham gia bằng mã mời
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button variant="outline" className="w-full" asChild>
                  <Link href={VPAY_ROUTES.APP_FINANCE}>
                    Mở Ví USDC/XLM &amp; Biên nhận
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>
    </PublicFrame>
  );
}
