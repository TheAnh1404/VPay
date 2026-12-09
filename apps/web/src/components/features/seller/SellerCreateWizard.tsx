"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  Lock,
  ShieldCheck,
  Sparkles,
  WalletCards,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Loader2,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOptionalAccount } from "@/components/live/session";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StepWizard, type WizardStep } from "@/components/shared/StepWizard";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { saveInviteToken } from "@/components/features/transactions/transaction-helpers";
import {
  computeCeilBaseUnitsFromVnd,
  computeVndFromBaseUnits,
  formatAssetFromBaseUnits,
  formatDurationVi,
  formatVndInteger,
  parseAssetToBaseUnits,
  parseVndInteger,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import type {
  CreateLiveDealInput,
  EscrowAsset,
  LivePolicy,
  LiveWalletOverview,
  PricingMode,
} from "@/types/vpay";

const WIZARD_STEPS: WizardStep[] = [
  { id: 1, title: "Hàng hóa & Định giá", description: "Tên, số lượng, giá VND/USDC" },
  {
    id: 2,
    title: "Cam kết & Thời hạn",
    description: "Hậu kiểm, gửi hàng, hoàn trả",
  },
  {
    id: 3,
    title: "Xem lại & Khởi tạo",
    description: "Tạo hợp đồng & liên kết mời",
  },
];

export function SellerCreateWizard() {
  const router = useRouter();
  const session = useOptionalAccount();
  const user = session?.user;

  const [policy, setPolicy] = useState<LivePolicy | null>(null);
  const [wallet, setWallet] = useState<LiveWalletOverview | null>(null);
  const [chosenWallet, setChosenWallet] = useState<string | undefined>(
    () => user?.address ?? user?.wallets?.[0] ?? undefined
  );
  const [choosingWallet, setChoosingWallet] = useState(false);
  const payoutWallet = user?.email ? (chosenWallet ?? user?.wallets?.[0]) : user?.address ?? undefined;
  const [policyLoading, setPolicyLoading] = useState(true);
  const [policyError, setPolicyError] = useState("");
  const [enablingTrustline, setEnablingTrustline] = useState(false);
  const [trustlineNotice, setTrustlineNotice] = useState("");

  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  // Step 1 fields
  const [title, setTitle] = useState("");
  const [selectedPricingMode, setPricingMode] = useState<PricingMode>();
  const [amountAssetInput, setAmountAssetInput] = useState("100");
  const [amountVndInput, setAmountVndInput] = useState("2500000");
  const [quantity, setQuantity] = useState(1);
  const [condition, setCondition] = useState("Nguyên bản, đầy đủ phụ kiện");
  const [description, setDescription] = useState("");

  // Step 2 fields
  const [commitments, setCommitments] = useState("");
  const [returnTerms, setReturnTerms] = useState(
    "Chấp nhận hoàn trả nếu sản phẩm không đúng mô tả hoặc lỗi kỹ thuật khi đồng kiểm."
  );
  const [inspectionSec, setInspectionSec] = useState<number>(259200);
  const [shipWindowSec, setShipWindowSec] = useState<number>(172800);

  // Idempotent requestId cache for exact payload
  const idempotencyRef = useRef<{ body: string; id: string } | null>(null);

  const loadPolicy = useCallback(async () => {
    setPolicyLoading(true);
    setPolicyError("");
    try {
      const [p, w] = await Promise.all([
        escrowService.getPolicy(),
        payoutWallet ? escrowService.getWallet(payoutWallet).catch(() => null) : null,
      ]);
      setPolicy(p);
      setWallet(w);
      if (p.inspection > 0) setInspectionSec(p.inspection);
      if (p.ship_window > 0) setShipWindowSec(p.ship_window);
    } catch (err) {
      setPolicyError(
        err instanceof Error ? err.message : "Không tải được chính sách hệ thống."
      );
    } finally {
      setPolicyLoading(false);
    }
  }, [payoutWallet]);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  const activeAssets = policy?.contracts?.length
    ? policy.contracts.filter((contract) => contract.status === "active").map((contract) => contract.assetCode)
    : policy?.usdcActive
      ? ["USDC"]
      : policy?.asset === "USDC" && policy.activeContractId
        ? ["USDC"]
        : policy?.xlmActive === false
          ? []
          : ["XLM"];
  const usdcAvailable = Boolean(policy?.usdcActive ?? activeAssets.includes("USDC"));
  const xlmAvailable = Boolean(policy?.xlmActive ?? activeAssets.includes("XLM"));
  const usesXlm = !usdcAvailable || (xlmAvailable && selectedPricingMode === "XLM_FIXED");
  const pricingMode = usesXlm ? "XLM_FIXED"
    : selectedPricingMode === "VND_QUOTED" ? "VND_QUOTED" : "USDC_FIXED";
  const escrowAsset: EscrowAsset = usesXlm ? "XLM" : "USDC";

  const parsedMinor = useMemo(() => {
    if (pricingMode === "VND_QUOTED") return null;
    try {
      const s = parseAssetToBaseUnits(amountAssetInput, escrowAsset);
      return BigInt(s) > 0n ? s : null;
    } catch {
      return null;
    }
  }, [amountAssetInput, escrowAsset, pricingMode]);

  const parsedVnd = useMemo(() => {
    if (pricingMode !== "VND_QUOTED") return null;
    try {
      return parseVndInteger(amountVndInput);
    } catch {
      return null;
    }
  }, [amountVndInput, pricingMode]);

  const sellerMissingUsdcTrustline =
    escrowAsset === "USDC" &&
    wallet !== null &&
    (!wallet.usdcTrustlineExists || wallet.usdcTrustlineAuthorized === false);

  const sellerTrustlineMinXlm =
    BigInt(wallet?.changeTrustReserveStroops ?? "5000000") + 1000n;
  const sellerInsufficientXlmForTrustline =
    sellerMissingUsdcTrustline &&
    wallet?.xlmSpendableStroops !== undefined &&
    BigInt(wallet.xlmSpendableStroops || "0") < sellerTrustlineMinXlm;

  const indicativeFx = policy?.fx;
  const indicativePreviewText = useMemo(() => {
    if (!indicativeFx?.vndPerUsdc || escrowAsset !== "USDC") return null;
    const num = indicativeFx.fxRateNum || indicativeFx.vndPerUsdc.replace(/[^\d]/g, "");
    const den = indicativeFx.fxRateDen || "1";
    if (!num) return null;
    if (pricingMode === "VND_QUOTED" && parsedVnd) {
      const estMinor = computeCeilBaseUnitsFromVnd(parsedVnd, num, den);
      if (estMinor !== "0") {
        return `Ước tính hiện tại: ~${formatAssetFromBaseUnits(estMinor, "USDC", { showUnit: true })} (1 USDC ≈ ${indicativeFx.vndPerUsdc} ₫)`;
      }
    }
    if (pricingMode === "USDC_FIXED" && parsedMinor) {
      const estVnd = computeVndFromBaseUnits(parsedMinor, num, den);
      if (estVnd !== "0") {
        return `Quy đổi tham khảo: ≈ ${formatVndInteger(estVnd)} (1 USDC ≈ ${indicativeFx.vndPerUsdc} ₫)`;
      }
    }
    return null;
  }, [indicativeFx, escrowAsset, pricingMode, parsedVnd, parsedMinor]);

  const handleChooseWallet = async () => {
    if (!session) return;
    setErrorMsg("");
    setTrustlineNotice("");
    setChoosingWallet(true);
    try {
      const address = await session.connect();
      setChosenWallet(address);
      setWallet(await escrowService.getWallet(address).catch(() => null));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Không thể kết nối Varial.");
    } finally {
      setChoosingWallet(false);
    }
  };

  const handleEnableTrustline = async () => {
    if (!payoutWallet) return;
    setErrorMsg("");
    setTrustlineNotice("");
    setEnablingTrustline(true);
    try {
      await escrowService.enableUsdcTrustline(
        payoutWallet,
        policy?.usdcIssuer
      );
      const updatedWallet = await escrowService.getWallet(payoutWallet).catch(() => null);
      if (updatedWallet) setWallet(updatedWallet);
      setTrustlineNotice(
        "Đã kích hoạt trustline USDC Circle cho ví người bán thành công."
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Không thể kích hoạt trustline USDC Circle."
      );
    } finally {
      setEnablingTrustline(false);
    }
  };

  const handleNext = () => {
    setErrorMsg("");
    if (step === 0) {
      if (!title.trim()) {
        setErrorMsg("Vui lòng nhập tên hàng hóa giao dịch.");
        return;
      }
      if (pricingMode === "VND_QUOTED" && !parsedVnd) {
        setErrorMsg("Giá trị VND phải là số nguyên dương (VD: 2500000).");
        return;
      }
      if (pricingMode !== "VND_QUOTED" && !parsedMinor) {
        setErrorMsg(
          `Giá trị ${escrowAsset} phải lớn hơn 0 (tối đa 7 chữ số thập phân).`
        );
        return;
      }
      if (!Number.isInteger(quantity) || quantity < 1) {
        setErrorMsg("Số lượng phải là số nguyên lớn hơn hoặc bằng 1.");
        return;
      }
      if (!condition.trim() || !description.trim()) {
        setErrorMsg("Vui lòng nhập tình trạng và mô tả chi tiết sản phẩm.");
        return;
      }
    }
    if (step === 1) {
      if (!commitments.trim() || !returnTerms.trim()) {
        setErrorMsg("Vui lòng nhập cam kết người bán và điều kiện trả hàng.");
        return;
      }
      if (inspectionSec < 1 || shipWindowSec < 1) {
        setErrorMsg("Thời hạn hậu kiểm và gửi hàng phải lớn hơn 0 giây.");
        return;
      }
    }
    setStep((s) => Math.min(WIZARD_STEPS.length - 1, s + 1));
  };

  const handleCreateDeal = async () => {
    setErrorMsg("");
    if (!payoutWallet) return;
    if (pricingMode === "VND_QUOTED" && !parsedVnd) {
      setErrorMsg("Số tiền VND không hợp lệ.");
      return;
    }
    if (pricingMode !== "VND_QUOTED" && !parsedMinor) {
      setErrorMsg(`Số tiền ${escrowAsset} không hợp lệ.`);
      return;
    }
    if (user?.disabled || user?.tradingRestricted) {
      setErrorMsg("Tài khoản của bạn đang bị hạn chế tạo giao dịch mới.");
      return;
    }

    setSubmitting(true);
    try {
      const payload: Omit<CreateLiveDealInput, "requestId"> = {
        walletAddress: payoutWallet,
        title: title.trim(),
        description: description.trim(),
        quantity,
        condition: condition.trim(),
        commitments: commitments.trim(),
        returnTerms: returnTerms.trim(),
        pricingMode,
        escrowAsset,
        ...(pricingMode === "VND_QUOTED"
          ? { amountVnd: parsedVnd! }
          : { amount: parsedMinor! }),
        inspection: inspectionSec,
        ship_window: shipWindowSec,
      };
      const serialized = JSON.stringify(payload);
      if (idempotencyRef.current?.body !== serialized) {
        idempotencyRef.current = {
          body: serialized,
          id: crypto.randomUUID(),
        };
      }

      const result = await escrowService.createDeal({
        ...payload,
        requestId: idempotencyRef.current.id,
      });

      if (result.invitation) {
        saveInviteToken(payoutWallet, result.id, result.invitation);
      }

      router.push(VPAY_ROUTES.APP_TX_INVITE(result.id));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Không thể khởi tạo giao dịch."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (policyLoading) {
    return <StateDisplay variant="loading" />;
  }

  if (policyError) {
    return (
      <StateDisplay
        variant="error"
        title="Không tải được cấu hình chính sách ký quỹ"
        description={policyError}
        onAction={() => void loadPolicy()}
      />
    );
  }

  if (!usdcAvailable && !xlmAvailable) {
    const missingItems = [
      !policy?.readiness?.hasUsdcContract &&
        "Hợp đồng Soroban USDC (SOROBAN_ESCROW_CONTRACT_ID_USDC)",
      !policy?.readiness?.hasAdminAddress &&
        "Địa chỉ quản trị (VPAY_ADMIN_ADDRESS)",
      !policy?.readiness?.hasCoordinatorSigner &&
        "Khóa điều phối viên (VPAY_COORDINATOR_SECRET)",
    ].filter(Boolean);
    const detailText = policy?.registryError
      ? `Lỗi cấu hình danh sách hợp đồng trên máy chủ: ${policy.registryError}`
      : missingItems.length > 0
        ? `Máy chủ VPay đang hoạt động trên Stellar Testnet nhưng chưa kích hoạt hợp đồng ký quỹ cho giao dịch mới. Còn thiếu trong apps/api/.env.local: ${missingItems.join(" • ")}.`
        : "Chưa có hợp đồng ký quỹ (USDC/XLM) ở trạng thái active trong cấu hình máy chủ.";
    return (
      <StateDisplay
        variant="setup"
        codeLabel={
          policy?.registryError
            ? "LỖI CẤU HÌNH HỢP ĐỒNG"
            : "CHƯA KÍCH HOẠT HỢP ĐỒNG TESTNET"
        }
        title="Chưa có hợp đồng ký quỹ khả dụng trên Testnet"
        description={detailText}
        actionLabel="Kiểm tra lại cấu hình"
        onAction={() => void loadPolicy()}
        secondaryActionLabel="Mở Trợ giúp Testnet"
        secondaryActionHref={VPAY_ROUTES.TESTNET}
      />
    );
  }

  if (user?.disabled || user?.tradingRestricted) {
    return (
      <StateDisplay
        variant="forbidden"
        title="Tài khoản đang bị hạn chế"
        description="Tài khoản hoặc ví hiện tại đang bị hạn chế tạo giao dịch mới. Bạn có thể gửi yêu cầu hỗ trợ trong VPay."
        actionLabel="Về bảng điều khiển"
        actionHref={VPAY_ROUTES.APP_DASHBOARD}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-xs font-medium text-vpay-muted">
        <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
          Tổng quan
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <Link
          href={VPAY_ROUTES.APP_SELLER_ORDERS}
          className="hover:text-vpay-ink"
        >
          Đơn hàng Người bán
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="font-semibold text-vpay-ink">Tạo giao dịch mới</span>
      </div>

      {/* Stepper */}
      <Card>
        <CardContent className="p-4">
          <StepWizard
            steps={WIZARD_STEPS}
            currentStepIndex={step}
            onStepClick={(idx) => {
              setErrorMsg("");
              setStep(idx);
            }}
          />
        </CardContent>
      </Card>

      {sellerMissingUsdcTrustline && (
        <Alert variant="warning">
          <WalletCards className="h-4 w-4" />
          <AlertTitle>Ví người bán chưa kích hoạt trustline USDC Circle</AlertTitle>
          <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span>
              Để người mua ký quỹ và bạn nhận giải ngân USDC Circle (
              <code className="font-mono-tabular">
                {truncateMiddle(policy?.usdcIssuer || "", 6, 4)}
              </code>
              ), ví của bạn cần bật trustline USDC (khóa dự trữ +0,5 XLM).
              {sellerInsufficientXlmForTrustline &&
                " Ví hiện chưa đủ 0,5 XLM khả dụng để bật trustline — hãy nạp XLM Testnet trước."}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {!sellerInsufficientXlmForTrustline && (
                <Button
                  type="button"
                  size="sm"
                  variant="accent"
                  disabled={enablingTrustline}
                  onClick={() => void handleEnableTrustline()}
                >
                  {enablingTrustline ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Đang mở Varial...
                    </>
                  ) : (
                    "Kích hoạt USDC Circle (1-click)"
                  )}
                </Button>
              )}
              {sellerInsufficientXlmForTrustline && payoutWallet && (
                <a
                  href={`https://friendbot.stellar.org/?addr=${encodeURIComponent(payoutWallet)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-vpay-emerald underline"
                >
                  Nạp XLM Testnet (Friendbot)
                </a>
              )}
              <Link href="/testnet" className="font-semibold text-vpay-emerald underline">
                Trợ giúp Testnet
              </Link>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {trustlineNotice && (
        <Alert variant="emerald">
          <CheckCircle2 className="h-4 w-4" />
          <AlertDescription className="text-xs">{trustlineNotice}</AlertDescription>
        </Alert>
      )}

      {errorMsg && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Kiểm tra lại thông tin</AlertTitle>
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {step === 0 && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-4">
                <CardTitle className="text-base">
                  1. Thông tin hàng hóa &amp; Phương thức định giá ({escrowAsset})
                </CardTitle>
                <Badge variant="emerald">
                  {policy?.network ?? "TESTNET"} • {escrowAsset}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-5 pt-6">
                <div className="space-y-2">
                  <Label htmlFor="deal-title">
                    Tên hàng hóa / giao dịch{" "}
                    <span className="text-vpay-danger">*</span>
                  </Label>
                  <Input
                    id="deal-title"
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="VD: MacBook Pro M3 Pro 14-inch 18GB/512GB..."
                  />
                </div>

                {/* Pricing Mode Selector */}
                <div className="space-y-2">
                  <Label>Chế độ định giá &amp; Tài sản ký quỹ</Label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={!usdcAvailable}
                      aria-pressed={pricingMode === "USDC_FIXED"}
                      onClick={() => setPricingMode("USDC_FIXED")}
                      className={`rounded-xl border p-3.5 text-left transition-all disabled:opacity-60 ${
                        pricingMode === "USDC_FIXED"
                          ? "border-primary bg-surface-lowest shadow-card ring-1 ring-primary/20"
                          : "border-border bg-surface-low/50 enabled:hover:bg-surface-lowest"
                      }`}
                    >
                      <div className="text-xs font-bold text-vpay-ink">
                        Ký quỹ trực tiếp bằng Circle USDC
                      </div>
                      <div className="mt-1 text-[11px] text-vpay-muted">
                        {usdcAvailable
                          ? "Người mua nạp đúng số USDC bạn nhập. Phí mạng Stellar trả riêng bằng XLM."
                          : "Hợp đồng ký quỹ USDC chưa được kích hoạt."}
                      </div>
                    </button>
                    {usdcAvailable && (
                      <button
                        type="button"
                        aria-pressed={pricingMode === "VND_QUOTED"}
                        onClick={() => setPricingMode("VND_QUOTED")}
                        className={`rounded-xl border p-3.5 text-left transition-all ${
                          pricingMode === "VND_QUOTED"
                            ? "border-primary bg-surface-lowest shadow-card ring-1 ring-primary/20"
                            : "border-border bg-surface-low/50 hover:bg-surface-lowest"
                        }`}
                      >
                        <div className="text-xs font-bold text-vpay-ink">
                          Niêm yết VND, ký quỹ USDC
                        </div>
                        <div className="mt-1 text-[11px] text-vpay-muted">
                          Hệ thống chốt tỷ giá Circle USDC khi người mua thanh toán.
                        </div>
                      </button>
                    )}
                    {xlmAvailable && (
                      <button
                        type="button"
                        aria-pressed={pricingMode === "XLM_FIXED"}
                        onClick={() => setPricingMode("XLM_FIXED")}
                        className={`rounded-xl border p-3.5 text-left transition-all ${
                          pricingMode === "XLM_FIXED"
                            ? "border-primary bg-surface-lowest shadow-card ring-1 ring-primary/20"
                            : "border-border bg-surface-low/50 hover:bg-surface-lowest"
                        }`}
                      >
                        <div className="text-xs font-bold text-vpay-ink">
                          Cố định bằng XLM (Legacy)
                        </div>
                        <div className="mt-1 text-[11px] text-vpay-muted">
                          Ký quỹ trực tiếp bằng native XLM trên hợp đồng cũ.
                        </div>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {pricingMode === "VND_QUOTED" ? (
                    <div className="space-y-2">
                      <Label htmlFor="deal-amount-vnd">
                        Giá bán niêm yết (VND){" "}
                        <span className="text-vpay-danger">*</span>
                      </Label>
                      <Input
                        id="deal-amount-vnd"
                        inputMode="numeric"
                        value={amountVndInput}
                        onChange={(e) => setAmountVndInput(e.target.value)}
                        placeholder="2500000"
                        className="font-mono-tabular text-base font-bold"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: "500k ₫", val: "500000" },
                          { label: "1 triệu ₫", val: "1000000" },
                          { label: "2,5 triệu ₫", val: "2500000" },
                          { label: "10 triệu ₫", val: "10000000" },
                        ].map((preset) => (
                          <button
                            key={preset.val}
                            type="button"
                            onClick={() => setAmountVndInput(preset.val)}
                            className="rounded bg-surface-low px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-vpay-muted hover:bg-surface-container hover:text-vpay-ink"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-vpay-muted">
                        Quy đổi sang Circle USDC làm tròn lên ở chữ số thập phân thứ 7 theo tỷ giá khóa
                        {policy?.fx
                          ? ` (hiệu lực ${policy.fx.quoteTtlSeconds}s, spread ${(policy.fx.spreadBps / 100).toFixed(2)}%).`
                          : "."}
                      </p>
                      {indicativePreviewText && (
                        <p className="font-mono-tabular text-[11px] font-semibold text-vpay-emerald-deep">
                          {indicativePreviewText}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Label htmlFor="deal-amount">
                        Tổng giá trị ký quỹ ({escrowAsset}){" "}
                        <span className="text-vpay-danger">*</span>
                      </Label>
                      <Input
                        id="deal-amount"
                        inputMode="decimal"
                        value={amountAssetInput}
                        onChange={(e) => setAmountAssetInput(e.target.value)}
                        placeholder="100"
                        className="font-mono-tabular text-base font-bold"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {["10", "25", "50", "100", "250"].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setAmountAssetInput(preset)}
                            className="rounded bg-surface-low px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-vpay-muted hover:bg-surface-container hover:text-vpay-ink"
                          >
                            {preset} {escrowAsset}
                          </button>
                        ))}
                      </div>
                      {indicativePreviewText && (
                        <p className="font-mono-tabular text-[11px] font-semibold text-vpay-emerald-deep">
                          {indicativePreviewText}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="deal-qty">
                      Số lượng <span className="text-vpay-danger">*</span>
                    </Label>
                    <Input
                      id="deal-qty"
                      type="number"
                      min={1}
                      value={quantity}
                      onChange={(e) =>
                        setQuantity(Math.max(1, Number(e.target.value) || 1))
                      }
                      className="font-mono-tabular"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="deal-condition">
                    Tình trạng sản phẩm{" "}
                    <span className="text-vpay-danger">*</span>
                  </Label>
                  <Input
                    id="deal-condition"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                    placeholder="VD: Mới 100% nguyên seal / 99% nguyên zin..."
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="deal-desc">
                    Mô tả chi tiết sản phẩm{" "}
                    <span className="text-vpay-danger">*</span>
                  </Label>
                  <Textarea
                    id="deal-desc"
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Ghi rõ thông số kỹ thuật, số serial/IMEI, phụ kiện đi kèm..."
                  />
                </div>
              </CardContent>
            </Card>
          )}

          {step === 1 && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-4">
                <CardTitle className="text-base">
                  2. Cam kết chất lượng &amp; Khung thời gian
                </CardTitle>
                <Badge variant="info">
                  Policy v{policy?.version ?? 1}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-5 pt-6">
                <div className="space-y-2">
                  <Label htmlFor="deal-commitments">
                    Cam kết của người bán{" "}
                    <span className="text-vpay-danger">*</span>
                  </Label>
                  <Textarea
                    id="deal-commitments"
                    rows={3}
                    value={commitments}
                    onChange={(e) => setCommitments(e.target.value)}
                    placeholder="VD: Máy nguyên bản chưa qua sửa chữa, bao test lỗi 72h..."
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="deal-return">
                    Điều kiện &amp; quy định trả hàng{" "}
                    <span className="text-vpay-danger">*</span>
                  </Label>
                  <Textarea
                    id="deal-return"
                    rows={3}
                    value={returnTerms}
                    onChange={(e) => setReturnTerms(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="deal-inspection">
                      Thời gian hậu kiểm (giây)
                    </Label>
                    <Input
                      id="deal-inspection"
                      type="number"
                      min={1}
                      value={inspectionSec}
                      onChange={(e) =>
                        setInspectionSec(
                          Math.max(1, Number(e.target.value) || 1)
                        )
                      }
                      className="font-mono-tabular"
                    />
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-vpay-muted">
                      <span>Tương đương: {formatDurationVi(inspectionSec)}</span>
                      {[
                        { label: "24h", sec: 86400 },
                        { label: "72h", sec: 259200 },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setInspectionSec(p.sec)}
                          className="rounded bg-surface-low px-2 py-0.5 font-semibold hover:bg-surface-container"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="deal-ship">Hạn gửi hàng (giây)</Label>
                    <Input
                      id="deal-ship"
                      type="number"
                      min={1}
                      value={shipWindowSec}
                      onChange={(e) =>
                        setShipWindowSec(
                          Math.max(1, Number(e.target.value) || 1)
                        )
                      }
                      className="font-mono-tabular"
                    />
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-vpay-muted">
                      <span>Tương đương: {formatDurationVi(shipWindowSec)}</span>
                      {[
                        { label: "24h", sec: 86400 },
                        { label: "48h", sec: 172800 },
                        { label: "72h", sec: 259200 },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setShipWindowSec(p.sec)}
                          className="rounded bg-surface-low px-2 py-0.5 font-semibold hover:bg-surface-container"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {step === 2 && (
            <Card>
              <CardHeader className="border-b border-border pb-4">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="h-4 w-4 text-vpay-emerald" />
                  3. Xác nhận khởi tạo hợp đồng &amp; tạo liên kết mời
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6 text-sm">
                <div className="rounded-xl border border-border bg-surface-low p-4 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-xs text-vpay-muted">Sản phẩm</div>
                      <div className="text-base font-bold text-vpay-ink">
                        {title} (SL: {quantity})
                      </div>
                    </div>
                    {pricingMode === "VND_QUOTED" && parsedVnd ? (
                      <div className="text-right">
                        <div className="font-mono-tabular text-lg font-bold text-vpay-ink">
                          {formatVndInteger(parsedVnd)}
                        </div>
                        <div className="text-xs font-medium text-vpay-emerald-deep">
                          Ký quỹ bằng Circle USDC (khóa tỷ giá khi mua)
                        </div>
                      </div>
                    ) : (
                      parsedMinor && (
                        <EscrowAmount
                          amount={parsedMinor}
                          asset={escrowAsset}
                          size="lg"
                          className="items-end"
                        />
                      )
                    )}
                  </div>
                  <div className="grid gap-2 text-xs sm:grid-cols-2">
                    <div>
                      <span className="text-vpay-muted">Tình trạng: </span>
                      <span className="font-medium text-vpay-ink">
                        {condition}
                      </span>
                    </div>
                    <div>
                      <span className="text-vpay-muted">Phí nền tảng: </span>
                      <span className="font-semibold text-vpay-emerald">
                        0 {escrowAsset} (phí gas mạng bằng XLM)
                      </span>
                    </div>
                    <div>
                      <span className="text-vpay-muted">Hậu kiểm: </span>
                      <span className="font-medium text-vpay-ink">
                        {formatDurationVi(inspectionSec)}
                      </span>
                    </div>
                    <div>
                      <span className="text-vpay-muted">Hạn gửi hàng: </span>
                      <span className="font-medium text-vpay-ink">
                        {formatDurationVi(shipWindowSec)}
                      </span>
                    </div>
                  </div>
                  <div className="border-t border-border pt-2 text-xs">
                    <div className="font-semibold text-vpay-ink">Cam kết:</div>
                    <p className="mt-0.5 text-vpay-muted">{commitments}</p>
                  </div>
                  <div className="text-xs">
                    <div className="font-semibold text-vpay-ink">
                      Điều kiện trả hàng:
                    </div>
                    <p className="mt-0.5 text-vpay-muted">{returnTerms}</p>
                  </div>
                </div>

                {user?.email && (
                  <div className="space-y-2 rounded-lg border border-border p-4">
                    <p className="text-sm font-semibold">Ví nhận tiền của giao dịch</p>
                    {payoutWallet && <p className="break-all font-mono text-xs">{payoutWallet}</p>}
                    <p className="text-xs text-vpay-muted">Chọn tài khoản trong Varial. Bạn có thể chọn ví khác cho giao dịch sau.</p>
                    <Button type="button" variant="outline" disabled={choosingWallet || submitting || enablingTrustline} onClick={() => void handleChooseWallet()}>
                      <WalletCards className="h-4 w-4" />
                      {choosingWallet ? "Đang kết nối Varial…" : payoutWallet ? "Đổi ví nhận tiền" : "Chọn ví nhận tiền"}
                    </Button>
                  </div>
                )}
                <Alert variant="info">
                  <ShieldCheck className="h-4 w-4" />
                  <AlertTitle>Cơ chế khóa điều khoản bất biến</AlertTitle>
                  <AlertDescription className="text-xs">
                    Sau khi tạo, hệ thống sinh mã mời duy nhất (
                    <code className="rounded bg-surface-container px-1 py-0.5 font-mono-tabular text-vpay-ink">
                      /join/...
                    </code>
                    ) để bạn gửi người mua xem điều khoản và nạp {escrowAsset}{" "}
                    vào hợp đồng Soroban. Yêu cầu này sử dụng khóa idempotent để
                    chống tạo trùng.
                  </AlertDescription>
                </Alert>
              </CardContent>
            </Card>
          )}

          {/* Step Navigation Buttons */}
          <div className="flex items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={step === 0 || submitting}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
            >
              <ArrowLeft className="h-4 w-4" />
              Quay lại
            </Button>

            {step < WIZARD_STEPS.length - 1 ? (
              <Button type="button" variant="default" onClick={handleNext}>
                Tiếp tục
                <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="button"
                variant="accent"
                disabled={submitting || choosingWallet || !payoutWallet}
                onClick={() => void handleCreateDeal()}
              >
                <CheckCircle2 className="h-4 w-4" />
                {submitting
                  ? "Đang khởi tạo giao dịch..."
                  : "Tạo giao dịch & Lấy liên kết mời"}
              </Button>
            )}
          </div>
        </div>

        {/* Right Summary Sidebar */}
        <Card className="lg:sticky lg:top-20 lg:col-span-4">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Lock className="h-4 w-4 text-vpay-emerald" />
              Tóm tắt hợp đồng {escrowAsset}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-4 text-xs">
            <div className="flex items-baseline justify-between">
              <span className="text-vpay-muted">Giá trị ký quỹ</span>
              {pricingMode === "VND_QUOTED" ? (
                parsedVnd ? (
                  <div className="text-right">
                    <div className="font-mono-tabular text-lg font-bold text-vpay-ink">
                      {formatVndInteger(parsedVnd)}
                    </div>
                    <div className="text-[11px] font-medium text-vpay-emerald-deep">
                      Quy đổi USDC khi checkout
                    </div>
                  </div>
                ) : (
                  <span className="font-mono-tabular font-semibold text-vpay-danger">
                    Chưa hợp lệ
                  </span>
                )
              ) : parsedMinor ? (
                <EscrowAmount
                  amount={parsedMinor}
                  asset={escrowAsset}
                  size="lg"
                  className="items-end"
                />
              ) : (
                <span className="font-mono-tabular font-semibold text-vpay-danger">
                  Chưa hợp lệ
                </span>
              )}
            </div>

            <div className="space-y-2 rounded-lg bg-surface-low p-3">
              <div className="flex justify-between">
                <span className="text-vpay-muted">Tài sản ký quỹ</span>
                <span className="font-mono-tabular font-semibold text-vpay-ink">
                  {escrowAsset === "USDC" ? "Circle USDC (SAC)" : "XLM (Legacy)"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-vpay-muted">Phí nền tảng VPay</span>
                <span className="font-mono-tabular font-semibold text-vpay-emerald">
                  0 {escrowAsset}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-vpay-muted">Phí mạng Stellar</span>
                <span className="font-semibold text-vpay-ink">
                  Trả riêng bằng XLM
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-vpay-muted">Mạng lưới</span>
                <span className="font-semibold text-vpay-ink">
                  Stellar Testnet
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-vpay-muted">Hạn hậu kiểm</span>
                <span className="font-semibold text-vpay-ink">
                  {formatDurationVi(inspectionSec)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-vpay-muted">Hạn gửi hàng</span>
                <span className="font-semibold text-vpay-ink">
                  {formatDurationVi(shipWindowSec)}
                </span>
              </div>
              {policy && (
                <div className="flex justify-between">
                  <span className="text-vpay-muted">Hạn hoàn trả (mặc định)</span>
                  <span className="font-semibold text-vpay-ink">
                    {formatDurationVi(policy.return_window)}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-start gap-2 text-vpay-muted">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
              <span>
                Chỉ đóng gói và bàn giao vận đơn sau khi trạng thái chuyển sang{" "}
                <strong className="text-vpay-ink">Đã ký quỹ (Funded)</strong>.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
