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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { TechDetails } from "@/components/shared/TechDetails";
import { CopyButton } from "@/components/features/checkout/CopyButton";
import {
  classifyWeb3Error,
  type Web3ErrorGuidance,
} from "@/components/features/transactions/transaction-helpers";
import { errorMessage } from "@/lib/errors";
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
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [wallet, setWallet] = useState<LiveWalletOverview | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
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
      setPolicyError(null);
      setWalletError(null);
      try {
        const [policyRes, walletRes] = await Promise.allSettled([
          escrowService.getPolicy(),
          activeAddress ? escrowService.getWallet(activeAddress) : Promise.resolve(null),
        ]);

        if (policyRes.status === "fulfilled") {
          setPolicy(policyRes.value);
        } else {
          setPolicy(null);
          setPolicyError(
            errorMessage(policyRes.reason, "Không kết nối được máy chủ cấu hình Testnet.")
          );
        }

        if (!activeAddress) {
          setWallet(null);
        } else if (walletRes.status === "fulfilled") {
          setWallet(walletRes.value);
        } else {
          setWallet(null);
          setWalletError(
            errorMessage(
              walletRes.reason,
              "Không thể tải số dư ví từ Horizon Testnet. Vui lòng thử lại."
            )
          );
        }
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
      setNotice("Đã kích hoạt khả năng nhận USDC trên Stellar Testnet thành công.");
      await loadInfo(true);
    } catch (err) {
      setErrorGuidance(
        classifyWeb3Error(err, "Không thể kích hoạt nhận USDC cho ví.")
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
              Stellar Testnet • Chuẩn bị ví USDC
            </Badge>
            <h1 className="text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
              Trợ giúp &amp; Chuẩn bị ví USDC trên Stellar Testnet
            </h1>
            <p className="max-w-2xl text-sm text-vpay-muted">
              Kiểm tra số dư ví, nhận XLM thử nghiệm miễn phí (Friendbot) để trả phí mạng (~0,1 XLM/lệnh) và kích hoạt nhận USDC trước khi ký quỹ giao dịch.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9"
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
            <Card className="rounded-xl">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <WalletCards className="h-4 w-4 text-vpay-emerald" />
                  1. Kiểm tra ví Varial &amp; Khả năng nhận USDC
                </CardTitle>
                <CardDescription>
                  Cần tối thiểu 1 XLM kích hoạt ví + 0,5 XLM dự trữ (hoàn lại được) để bật nhận USDC và phí mạng (~0,1 XLM / lệnh).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 pt-5 text-xs">
                {!user ? (
                  <div className="space-y-3 rounded-xl border border-border bg-surface-low p-4">
                    <p className="text-sm font-medium text-vpay-ink">
                      Đăng nhập hoặc kết nối ví Varial để kiểm tra số dư USDC, XLM và trạng thái nhận USDC.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="accent" disabled={connecting} onClick={() => void handleConnect()}>
                        {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <WalletCards className="h-4 w-4" />}
                        Kết nối Varial ngay
                      </Button>
                      <Button asChild variant="outline">
                        <Link href={VPAY_ROUTES.LOGIN}>Đăng nhập bằng Email</Link>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {Boolean(user.wallets?.length) && (
                      <div className="space-y-1.5">
                        <Label htmlFor="testnet-wallet-select" className="text-xs font-semibold text-vpay-ink">
                          Ví đang kiểm tra
                        </Label>
                        <div className="flex flex-wrap items-center gap-2">
                          <Select value={activeAddress ?? ""} onValueChange={setSelectedWallet}>
                            <SelectTrigger
                              id="testnet-wallet-select"
                              aria-label="Chọn ví Varial để kiểm tra"
                              className="max-w-md font-mono-tabular text-xs"
                            >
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
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="min-h-9"
                              disabled={connecting}
                              onClick={() => void handleConnect()}
                            >
                              Thêm ví Varial
                            </Button>
                          )}
                        </div>
                      </div>
                    )}

                    {!activeAddress ? (
                      <div className="space-y-3 rounded-xl border border-border bg-surface-low p-4">
                        <p className="text-sm text-vpay-muted">
                          Tài khoản Email của bạn chưa liên kết ví Varial nào.
                        </p>
                        <Button type="button" variant="accent" disabled={connecting} onClick={() => void handleConnect()}>
                          <WalletCards className="h-4 w-4" />
                          Liên kết ví Varial ngay
                        </Button>
                      </div>
                    ) : walletError ? (
                      <StateDisplay
                        variant="error"
                        compact
                        title="Không thể tải số dư từ Horizon Testnet"
                        description={walletError}
                        actionLabel="Thử lại"
                        onAction={() => void loadInfo(true)}
                      />
                    ) : wallet ? (
                      <div className="space-y-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="rounded-xl border border-border bg-surface-low p-3.5">
                            <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                              Số dư USDC
                            </div>
                            <EscrowAmount
                              amount={wallet.walletBalanceUsdcMinor ?? wallet.walletBalanceUsdc ?? "0"}
                              asset="USDC"
                              unit={wallet.walletBalanceUsdcMinor ? "base" : "decimal"}
                              size="lg"
                              className="mt-1"
                            />
                            {wallet.balancesByAsset?.USDC && (
                              <p className="mt-1 font-mono-tabular text-xs text-vpay-muted">
                                Khả dụng:{" "}
                                {formatAssetFromBaseUnits(wallet.balancesByAsset.USDC.spendableMinor, "USDC", { showUnit: true })}
                              </p>
                            )}
                          </div>

                          <div className="rounded-xl border border-border bg-surface-low p-3.5">
                            <div className="text-xs font-semibold uppercase tracking-wider text-vpay-muted">
                              Số dư XLM (Phí mạng &amp; Dự trữ)
                            </div>
                            <EscrowAmount
                              amount={wallet.walletBalanceXlmStroops ?? wallet.walletBalanceXlm}
                              asset="XLM"
                              unit={wallet.walletBalanceXlmStroops ? "base" : "decimal"}
                              size="lg"
                              className="mt-1"
                            />
                            {wallet.xlmSpendableStroops && (
                              <p className="mt-1 font-mono-tabular text-xs text-vpay-muted">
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
                                  ? "Ví đã sẵn sàng nhận & ký quỹ USDC"
                                  : "Ví chưa bật nhận đồng USDC"}
                              </div>
                              <div className="text-xs text-vpay-muted">
                                Ví: <code className="font-mono-tabular">{truncateMiddle(activeAddress, 8, 6)}</code>
                                {Boolean(wallet.wrongIssuerUsdcCount && wallet.wrongIssuerUsdcCount > 0) &&
                                  ` • Lưu ý: có ${wallet.wrongIssuerUsdcCount} USDC khác nhà phát hành`}
                              </div>
                            </div>
                          </div>

                          {!hasTrustline && (
                            <Button
                              type="button"
                              size="sm"
                              variant="accent"
                              className="min-h-9"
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
                            <AlertTitle>Cần nạp XLM Testnet trước khi bật nhận USDC</AlertTitle>
                            <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span>
                                Ví cần tối thiểu 0,5 XLM khả dụng để mở quyền nhận USDC và trả phí mạng (~0,1 XLM / lệnh).
                              </span>
                              <a
                                href={`https://friendbot.stellar.org/?addr=${encodeURIComponent(activeAddress)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-vpay-emerald underline"
                              >
                                Nạp XLM miễn phí (Friendbot)
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </AlertDescription>
                          </Alert>
                        )}
                      </div>
                    ) : (
                      <StateDisplay
                        variant="loading"
                        compact
                        title="Đang kiểm tra số dư ví trên Testnet…"
                        description="Đang đồng bộ số dư USDC và XLM từ mạng lưới Stellar Testnet."
                      />
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Faucet Steps */}
            <Card className="rounded-xl">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Coins className="h-4 w-4 text-vpay-emerald" />
                  2. Nhận XLM phí mạng &amp; Chuẩn bị USDC thử nghiệm
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pt-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-low p-3.5">
                  <div>
                    <div className="font-semibold text-vpay-ink">Bước A: Nhận XLM Testnet miễn phí (Friendbot)</div>
                    <div className="text-vpay-muted">Dùng để kích hoạt ví, giữ 0,5 XLM dự trữ hoàn lại được và trả phí mạng (~0,1 XLM / lệnh).</div>
                  </div>
                  <Button variant="outline" size="sm" className="min-h-9" asChild>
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
                    <div className="font-semibold text-vpay-ink">Bước B: Kiểm tra đồng USDC đang sử dụng</div>
                    <div className="text-vpay-muted">
                      Đảm bảo ví đã bật nhận USDC đúng địa chỉ phát hành{" "}
                      <code className="font-mono-tabular">
                        {usdcIssuer ? truncateMiddle(usdcIssuer, 8, 6) : "mặc định"}
                      </code>{" "}
                      và có đủ số dư trước khi ký nạp ký quỹ.
                    </div>
                  </div>
                  {usdcIssuer && (
                    <CopyButton value={usdcIssuer} label="Sao chép địa chỉ" size="sm" />
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Right: Status & Quick Navigation + Collapsed Developer Info */}
          <div className="space-y-6 lg:col-span-5">
            <Card className="rounded-xl">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="text-base">Trạng thái mạng &amp; USDC Testnet</CardTitle>
                <CardDescription>
                  Tình trạng sẵn sàng cho giao dịch ký quỹ USDC trên môi trường thử nghiệm
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 pt-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-vpay-muted">Mạng lưới</span>
                  <span className="font-mono-tabular font-semibold text-vpay-ink">
                    {policy?.network ?? "TESTNET"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-vpay-muted">Trạng thái ký quỹ USDC</span>
                  <Badge variant={usdcContract || policy?.usdcActive ? "emerald" : "warning"}>
                    {usdcContract || policy?.usdcActive ? "Đang hoạt động" : "Chưa bật"}
                  </Badge>
                </div>

                {policyError && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle className="text-xs">Không tải được trạng thái máy chủ</AlertTitle>
                    <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span>{policyError}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-9"
                        disabled={loading || refreshing}
                        onClick={() => void loadInfo(true)}
                      >
                        Thử lại
                      </Button>
                    </AlertDescription>
                  </Alert>
                )}

                {policy?.fx && (
                  <div className="rounded-lg border border-border bg-surface-low p-3 text-xs text-vpay-muted">
                    Quy đổi VND → USDC: giữ báo giá {policy.fx.quoteTtlSeconds} giây • chênh lệch{" "}
                    {(policy.fx.spreadBps / 100).toFixed(2)}%
                    {policy.fx.vndPerUsdc ? ` • 1 USDC ≈ ${policy.fx.vndPerUsdc} ₫` : ""}
                  </div>
                )}

                <TechDetails summary="Dành cho nhà phát triển">
                  <div className="space-y-3">
                    <p className="text-vpay-muted">
                      Cấu hình đồng bộ từ <code className="font-mono-tabular">/api/v1/policy</code>.
                    </p>

                    {policy?.registryError && (
                      <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertTitle className="text-xs">Lỗi registry hợp đồng</AlertTitle>
                        <AlertDescription className="text-xs">
                          {policy.registryError}
                        </AlertDescription>
                      </Alert>
                    )}

                    {policy && !usdcContract && !policy.usdcActive && !policy.registryError && (
                      <div className="space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-50 p-3 text-amber-950">
                        <p className="font-semibold">
                          Chưa kích hoạt hợp đồng Soroban USDC trong{" "}
                          <code className="font-mono-tabular">apps/api/.env.local</code>:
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
                          Chạy:{" "}
                          <code className="font-mono-tabular">
                            npm --workspace=apps/api run deploy:usdc:testnet -- --check
                          </code>
                        </p>
                      </div>
                    )}

                    {usdcIssuer && (
                      <div className="space-y-1 rounded-lg bg-surface-lowest p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-vpay-muted">Testnet USDC Issuer</span>
                          <CopyButton value={usdcIssuer} label="Sao chép" size="sm" />
                        </div>
                        <code className="block break-all font-mono-tabular text-[11px] text-vpay-ink">
                          {usdcIssuer}
                        </code>
                      </div>
                    )}

                    {usdcSac && (
                      <div className="space-y-1 rounded-lg bg-surface-lowest p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-vpay-muted">USDC SAC Token Contract</span>
                          <CopyButton value={usdcSac} label="Sao chép" size="sm" />
                        </div>
                        <code className="block break-all font-mono-tabular text-[11px] text-vpay-ink">
                          {usdcSac}
                        </code>
                      </div>
                    )}

                    {escrowContractId && (
                      <div className="space-y-1 rounded-lg bg-surface-lowest p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-vpay-muted">Soroban USDC Escrow Contract</span>
                          <a
                            href={stellarService.getExplorerContractUrl(escrowContractId, policy?.network ?? "TESTNET")}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-9 items-center gap-1 font-semibold text-vpay-emerald hover:underline"
                          >
                            Explorer <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        <code className="block break-all font-mono-tabular text-[11px] text-vpay-ink">
                          {escrowContractId}
                        </code>
                      </div>
                    )}
                  </div>
                </TechDetails>
              </CardContent>
            </Card>

            <Card className="rounded-xl">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Bắt đầu giao dịch Testnet</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                <Button variant="accent" className="w-full" asChild>
                  <Link href={VPAY_ROUTES.APP_TX_NEW}>
                    {user ? "Tạo giao dịch ký quỹ USDC mới" : "Tạo giao dịch USDC (cần đăng nhập)"}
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
                    {user ? "Mở Ví USDC & Biên nhận" : "Mở Ví & Biên nhận (cần đăng nhập)"}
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
