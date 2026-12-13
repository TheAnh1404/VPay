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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { useOptionalAccount } from "@/components/live/session";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StepWizard, type WizardStep } from "@/components/shared/StepWizard";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { DurationInput } from "@/components/features/transactions/DurationInput";
import {
  parseVndInput,
  saveInviteToken,
} from "@/components/features/transactions/transaction-helpers";
import { errorMessage } from "@/lib/errors";
import {
  computeCeilBaseUnitsFromVnd,
  computeVndFromBaseUnits,
  formatAssetFromBaseUnits,
  formatDurationVi,
  formatVndInteger,
  parseAssetToBaseUnits,
  truncateMiddle,
} from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { cn } from "@/lib/utils";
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
    description: `${TERMS.INSPECTION}, gửi hàng, hoàn trả`,
  },
  {
    id: 3,
    title: "Xem lại & Khởi tạo",
    description: "Tạo giao dịch & liên kết mời",
  },
];

function scrollToField(elementId: string) {
  if (typeof document === "undefined") return;
  const el = document.getElementById(elementId);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  if (typeof (el as HTMLElement).focus === "function") {
    (el as HTMLElement).focus({ preventScroll: true });
  }
}

export function SellerCreateWizard() {
  const router = useRouter();
  const session = useOptionalAccount();
  const user = session?.user;
  const { pushToast } = useToast();

  const [policy, setPolicy] = useState<LivePolicy | null>(null);
  const [wallet, setWallet] = useState<LiveWalletOverview | null>(null);
  const [chosenWallet, setChosenWallet] = useState<string | undefined>(
    () => user?.address ?? user?.wallets?.[0] ?? undefined
  );
  const [choosingWallet, setChoosingWallet] = useState(false);
  const availableWallets = useMemo(
    () =>
      user?.wallets?.length
        ? user.wallets
        : user?.address
          ? [user.address]
          : [],
    [user?.address, user?.wallets]
  );
  const payoutWallet = user?.email
    ? chosenWallet ?? availableWallets[0]
    : user?.address ?? undefined;
  const [policyLoading, setPolicyLoading] = useState(true);
  const [policyError, setPolicyError] = useState("");
  const [enablingTrustline, setEnablingTrustline] = useState(false);
  const [confirmTrustlineOpen, setConfirmTrustlineOpen] = useState(false);
  const [trustlineNotice, setTrustlineNotice] = useState("");

  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Step 1 fields — never pre-fill money amounts
  const [title, setTitle] = useState("");
  const [selectedPricingMode, setPricingMode] = useState<PricingMode>();
  const [amountAssetInput, setAmountAssetInput] = useState("");
  const [amountVndInput, setAmountVndInput] = useState("");
  const [quantityInput, setQuantityInput] = useState("1");
  const [condition, setCondition] = useState("Nguyên bản, đầy đủ phụ kiện");
  const [description, setDescription] = useState("");

  // Step 2 fields
  const [commitments, setCommitments] = useState("");
  const [returnTerms, setReturnTerms] = useState(
    `Chấp nhận hoàn trả nếu sản phẩm không đúng mô tả hoặc lỗi kỹ thuật khi ${TERMS.INSPECTION.toLowerCase()}.`
  );
  const [inspectionSec, setInspectionSec] = useState<number>(259200);
  const [shipWindowSec, setShipWindowSec] = useState<number>(172800);

  // Resync wallet selection when session user or linked wallets change
  useEffect(() => {
    if (!user) {
      setChosenWallet(undefined);
      return;
    }
    if (availableWallets.length === 0) {
      setChosenWallet(undefined);
      return;
    }
    setChosenWallet((prev) => {
      if (prev && availableWallets.includes(prev)) return prev;
      return user.address ?? availableWallets[0];
    });
  }, [user, availableWallets]);

  // Idempotent requestId cache for exact payload
  const idempotencyRef = useRef<{ body: string; id: string } | null>(null);

  const policyLoadedRef = useRef(false);

  const loadPolicy = useCallback(async () => {
    setPolicyLoading(true);
    setPolicyError("");
    try {
      const p = await escrowService.getPolicy();
      setPolicy(p);
      if (!policyLoadedRef.current) {
        if (p.inspection > 0) setInspectionSec(p.inspection);
        if (p.ship_window > 0) setShipWindowSec(p.ship_window);
        policyLoadedRef.current = true;
      }
    } catch (err) {
      setPolicyError(
        err instanceof Error ? err.message : "Không tải được chính sách hệ thống."
      );
    } finally {
      setPolicyLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  useEffect(() => {
    if (!payoutWallet) {
      setWallet(null);
      return;
    }
    let active = true;
    escrowService
      .getWallet(payoutWallet)
      .then((w) => {
        if (active) setWallet(w);
      })
      .catch(() => {
        if (active) setWallet(null);
      });
    return () => {
      active = false;
    };
  }, [payoutWallet]);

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
      return parseVndInput(amountVndInput);
    } catch {
      return null;
    }
  }, [amountVndInput, pricingMode]);

  const parsedQuantity = useMemo(() => {
    const trimmed = quantityInput.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isInteger(n) && n >= 1 ? n : null;
  }, [quantityInput]);

  const pricingCardCount =
    (usdcAvailable ? 2 : 0) + (xlmAvailable ? 1 : 0);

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
  const estimatedUsdcMinor = useMemo(() => {
    if (!indicativeFx?.vndPerUsdc || escrowAsset !== "USDC" || pricingMode !== "VND_QUOTED" || !parsedVnd) {
      return null;
    }
    const num = indicativeFx.fxRateNum || indicativeFx.vndPerUsdc.replace(/[^\d]/g, "");
    const den = indicativeFx.fxRateDen || "1";
    if (!num) return null;
    const estMinor = computeCeilBaseUnitsFromVnd(parsedVnd, num, den);
    return estMinor !== "0" ? estMinor : null;
  }, [indicativeFx, escrowAsset, pricingMode, parsedVnd]);

  const indicativePreviewText = useMemo(() => {
    if (!indicativeFx?.vndPerUsdc || escrowAsset !== "USDC") return null;
    const num = indicativeFx.fxRateNum || indicativeFx.vndPerUsdc.replace(/[^\d]/g, "");
    const den = indicativeFx.fxRateDen || "1";
    if (!num) return null;
    if (pricingMode === "VND_QUOTED" && estimatedUsdcMinor) {
      return `Ước tính hiện tại: ~${formatAssetFromBaseUnits(estimatedUsdcMinor, "USDC", { showUnit: true })} (1 USDC ≈ ${indicativeFx.vndPerUsdc} ₫)`;
    }
    if (pricingMode === "USDC_FIXED" && parsedMinor) {
      const estVnd = computeVndFromBaseUnits(parsedMinor, num, den);
      if (estVnd !== "0") {
        return `Quy đổi tham khảo: ≈ ${formatVndInteger(estVnd)} (1 USDC ≈ ${indicativeFx.vndPerUsdc} ₫)`;
      }
    }
    return null;
  }, [indicativeFx, escrowAsset, pricingMode, estimatedUsdcMinor, parsedMinor]);

  const handleChooseWallet = async () => {
    if (!session) return;
    setErrorMsg("");
    setTrustlineNotice("");
    setChoosingWallet(true);
    try {
      const address = await session.connect();
      setChosenWallet(address);
      setWallet(await escrowService.getWallet(address).catch(() => null));
      pushToast({
        title: "Đã cập nhật ví nhận tiền",
        description: truncateMiddle(address, 6, 4),
        tone: "emerald",
      });
    } catch (err) {
      setErrorMsg(errorMessage(err, "Không thể kết nối ví Varial."));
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
      setConfirmTrustlineOpen(false);
      const msg = "Đã kích hoạt trustline USDC cho ví người bán thành công.";
      setTrustlineNotice(msg);
      pushToast({ title: "Đã bật USDC cho ví", description: msg, tone: "emerald" });
    } catch (err) {
      setErrorMsg(errorMessage(err, "Không thể kích hoạt trustline USDC."));
      setConfirmTrustlineOpen(false);
    } finally {
      setEnablingTrustline(false);
    }
  };

  const validateStep1 = (): boolean => {
    const errs: Record<string, string> = {};
    let firstId = "";
    const pushErr = (key: string, msg: string, elId: string) => {
      errs[key] = msg;
      if (!firstId) firstId = elId;
    };

    if (!title.trim()) {
      pushErr("title", "Vui lòng nhập tên hàng hóa giao dịch.", "deal-title");
    }
    if (pricingMode === "VND_QUOTED") {
      if (!amountVndInput.trim()) {
        pushErr("amountVnd", "Vui lòng nhập giá bán bằng VND.", "deal-amount-vnd");
      } else if (!parsedVnd) {
        pushErr("amountVnd", "Giá trị VND phải là số nguyên dương (VD: 2.500.000).", "deal-amount-vnd");
      }
    } else {
      if (!amountAssetInput.trim()) {
        pushErr("amountAsset", `Vui lòng nhập giá trị ký quỹ (${escrowAsset}).`, "deal-amount");
      } else if (!parsedMinor) {
        pushErr(
          "amountAsset",
          `Giá trị ${escrowAsset} phải lớn hơn 0 (tối đa 7 chữ số thập phân).`,
          "deal-amount"
        );
      }
    }
    if (!parsedQuantity) {
      pushErr("quantity", "Số lượng phải là số nguyên lớn hơn hoặc bằng 1.", "deal-qty");
    }
    if (!condition.trim()) {
      pushErr("condition", "Vui lòng nhập tình trạng sản phẩm.", "deal-condition");
    }
    if (!description.trim()) {
      pushErr("description", "Vui lòng nhập mô tả chi tiết sản phẩm.", "deal-desc");
    }

    setFieldErrors((prev) => ({
      ...prev,
      title: errs.title ?? "",
      amountVnd: errs.amountVnd ?? "",
      amountAsset: errs.amountAsset ?? "",
      quantity: errs.quantity ?? "",
      condition: errs.condition ?? "",
      description: errs.description ?? "",
    }));

    if (firstId) {
      setErrorMsg("Vui lòng kiểm tra lại các trường được đánh dấu bên dưới.");
      scrollToField(firstId);
      return false;
    }
    return true;
  };

  const validateStep2 = (): boolean => {
    const errs: Record<string, string> = {};
    let firstId = "";
    const pushErr = (key: string, msg: string, elId: string) => {
      errs[key] = msg;
      if (!firstId) firstId = elId;
    };

    if (!commitments.trim()) {
      pushErr("commitments", "Vui lòng nhập cam kết của người bán.", "deal-commitments");
    }
    if (!returnTerms.trim()) {
      pushErr("returnTerms", "Vui lòng nhập điều kiện & quy định trả hàng.", "deal-return");
    }
    if (inspectionSec < 3600) {
      pushErr("inspection", `Thời gian ${TERMS.INSPECTION.toLowerCase()} tối thiểu là 1 giờ.`, "deal-inspection");
    }
    if (shipWindowSec < 3600) {
      pushErr("shipWindow", "Hạn gửi hàng tối thiểu là 1 giờ.", "deal-ship");
    }

    setFieldErrors((prev) => ({
      ...prev,
      commitments: errs.commitments ?? "",
      returnTerms: errs.returnTerms ?? "",
      inspection: errs.inspection ?? "",
      shipWindow: errs.shipWindow ?? "",
    }));

    if (firstId) {
      setErrorMsg("Vui lòng kiểm tra lại các trường được đánh dấu bên dưới.");
      scrollToField(firstId);
      return false;
    }
    return true;
  };

  const handleNext = () => {
    setErrorMsg("");
    if (step === 0 && !validateStep1()) return;
    if (step === 1 && !validateStep2()) return;
    setStep((s) => Math.min(WIZARD_STEPS.length - 1, s + 1));
  };

  const handleCreateDeal = async () => {
    setErrorMsg("");
    if (!validateStep1()) {
      setStep(0);
      return;
    }
    if (!validateStep2()) {
      setStep(1);
      return;
    }
    if (!payoutWallet) {
      setErrorMsg(`Vui lòng kết nối hoặc chọn ${TERMS.VARIAL_WALLET} nhận tiền trước khi tạo giao dịch.`);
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
        quantity: parsedQuantity!,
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

      pushToast({
        title: "Đã tạo giao dịch ký quỹ",
        description: "Đang chuyển sang trang chia sẻ lời mời người mua.",
        tone: "emerald",
      });
      router.push(VPAY_ROUTES.APP_TX_INVITE(result.id));
    } catch (err) {
      setErrorMsg(errorMessage(err, "Không thể khởi tạo giao dịch."));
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
      <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-vpay-muted">
        <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
          Tổng quan
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <Link
          href={VPAY_ROUTES.APP_TRANSACTIONS("selling")}
          className="hover:text-vpay-ink"
        >
          {TERMS.SELLER_ORDER}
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
          <AlertTitle>Ví người bán chưa kích hoạt trustline USDC</AlertTitle>
          <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span>
              Để người mua ký quỹ và bạn nhận giải ngân USDC (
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
                  className="min-h-9"
                  disabled={enablingTrustline}
                  onClick={() => setConfirmTrustlineOpen(true)}
                >
                  {enablingTrustline ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Đang mở Varial...
                    </>
                  ) : (
                    "Kích hoạt USDC cho ví"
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
                    onChange={(e) => {
                      setTitle(e.target.value);
                      if (fieldErrors.title) setFieldErrors((p) => ({ ...p, title: "" }));
                    }}
                    onBlur={() => {
                      if (!title.trim()) {
                        setFieldErrors((p) => ({ ...p, title: "Vui lòng nhập tên hàng hóa giao dịch." }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.title)}
                    aria-describedby={fieldErrors.title ? "deal-title-error" : undefined}
                    placeholder="VD: MacBook Pro M3 Pro 14-inch 18GB/512GB..."
                    className={cn(fieldErrors.title && "border-vpay-danger focus-visible:ring-vpay-danger")}
                  />
                  {fieldErrors.title && (
                    <p id="deal-title-error" role="alert" className="text-xs font-medium text-vpay-danger">
                      {fieldErrors.title}
                    </p>
                  )}
                </div>

                {/* Pricing Mode Selector */}
                <div className="space-y-2">
                  <Label>Chế độ định giá &amp; Tài sản ký quỹ</Label>
                  <div
                    className={cn(
                      "grid gap-3",
                      pricingCardCount >= 3
                        ? "grid-cols-1 md:grid-cols-3"
                        : pricingCardCount === 2
                          ? "grid-cols-1 sm:grid-cols-2"
                          : "grid-cols-1"
                    )}
                  >
                    <button
                      type="button"
                      disabled={!usdcAvailable}
                      aria-pressed={pricingMode === "USDC_FIXED"}
                      onClick={() => {
                        setPricingMode("USDC_FIXED");
                        setFieldErrors((p) => ({ ...p, amountVnd: "", amountAsset: "" }));
                      }}
                      className={`rounded-xl border p-3.5 text-left transition-all disabled:opacity-60 ${
                        pricingMode === "USDC_FIXED"
                          ? "border-primary bg-surface-lowest shadow-card ring-1 ring-primary/20"
                          : "border-border bg-surface-low/50 enabled:hover:bg-surface-lowest"
                      }`}
                    >
                      <div className="text-xs font-bold text-vpay-ink">
                        Ký quỹ trực tiếp bằng USDC
                      </div>
                      <div className="mt-1 text-[11px] leading-relaxed text-vpay-muted">
                        {usdcAvailable
                          ? "Người mua nạp đúng số USDC bạn nhập. Phí mạng ~0,1 XLM / lệnh."
                          : "Hợp đồng ký quỹ USDC chưa được kích hoạt."}
                      </div>
                    </button>
                    {usdcAvailable && (
                      <button
                        type="button"
                        aria-pressed={pricingMode === "VND_QUOTED"}
                        onClick={() => {
                          setPricingMode("VND_QUOTED");
                          setFieldErrors((p) => ({ ...p, amountVnd: "", amountAsset: "" }));
                        }}
                        className={`rounded-xl border p-3.5 text-left transition-all ${
                          pricingMode === "VND_QUOTED"
                            ? "border-primary bg-surface-lowest shadow-card ring-1 ring-primary/20"
                            : "border-border bg-surface-low/50 hover:bg-surface-lowest"
                        }`}
                      >
                        <div className="text-xs font-bold text-vpay-ink">
                          Niêm yết VND, ký quỹ USDC
                        </div>
                        <div className="mt-1 text-[11px] leading-relaxed text-vpay-muted">
                          Nhập giá bằng VND; hệ thống khóa tỷ giá USDC khi người mua thanh toán.
                        </div>
                      </button>
                    )}
                    {xlmAvailable && (
                      <button
                        type="button"
                        aria-pressed={pricingMode === "XLM_FIXED"}
                        onClick={() => {
                          setPricingMode("XLM_FIXED");
                          setFieldErrors((p) => ({ ...p, amountVnd: "", amountAsset: "" }));
                        }}
                        className={`rounded-xl border p-3.5 text-left transition-all ${
                          pricingMode === "XLM_FIXED"
                            ? "border-primary bg-surface-lowest shadow-card ring-1 ring-primary/20"
                            : "border-border bg-surface-low/50 hover:bg-surface-lowest"
                        }`}
                      >
                        <div className="text-xs font-bold text-vpay-ink">
                          Cố định bằng XLM (Hệ cũ)
                        </div>
                        <div className="mt-1 text-[11px] leading-relaxed text-vpay-muted">
                          Ký quỹ bằng XLM trên hợp đồng phiên bản cũ.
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
                        onChange={(e) => {
                          setAmountVndInput(e.target.value);
                          if (fieldErrors.amountVnd) setFieldErrors((p) => ({ ...p, amountVnd: "" }));
                        }}
                        onBlur={() => {
                          if (!amountVndInput.trim()) return;
                          if (!parsedVnd) {
                            setFieldErrors((p) => ({
                              ...p,
                              amountVnd: "Giá trị VND phải là số nguyên dương (VD: 2.500.000).",
                            }));
                          }
                        }}
                        aria-invalid={Boolean(fieldErrors.amountVnd)}
                        aria-describedby={fieldErrors.amountVnd ? "deal-amount-vnd-error" : undefined}
                        placeholder="Nhập số tiền VND (VD: 2.500.000)"
                        className={cn(
                          "font-mono-tabular text-base font-bold",
                          fieldErrors.amountVnd && "border-vpay-danger focus-visible:ring-vpay-danger"
                        )}
                      />
                      {parsedVnd && (
                        <div className="rounded-md bg-surface-low px-2.5 py-1.5 font-mono-tabular text-xs font-bold text-vpay-ink">
                          Giá hiển thị: {formatVndInteger(parsedVnd)}
                        </div>
                      )}
                      {fieldErrors.amountVnd && (
                        <p id="deal-amount-vnd-error" role="alert" className="text-xs font-medium text-vpay-danger">
                          {fieldErrors.amountVnd}
                        </p>
                      )}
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
                            onClick={() => {
                              setAmountVndInput(preset.val);
                              setFieldErrors((p) => ({ ...p, amountVnd: "" }));
                            }}
                            className="min-h-9 rounded bg-surface-low px-2.5 py-1 font-mono-tabular text-[11px] font-semibold text-vpay-muted hover:bg-surface-container hover:text-vpay-ink"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-vpay-muted">
                        Quy đổi sang USDC làm tròn lên ở chữ số thập phân thứ 7 theo tỷ giá khóa
                        {policy?.fx
                          ? ` (hiệu lực ${policy.fx.quoteTtlSeconds} giây, chênh lệch tỷ giá ${(policy.fx.spreadBps / 100).toFixed(2)}%).`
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
                        onChange={(e) => {
                          setAmountAssetInput(e.target.value);
                          if (fieldErrors.amountAsset) setFieldErrors((p) => ({ ...p, amountAsset: "" }));
                        }}
                        onBlur={() => {
                          if (!amountAssetInput.trim()) return;
                          if (!parsedMinor) {
                            setFieldErrors((p) => ({
                              ...p,
                              amountAsset: `Giá trị ${escrowAsset} phải lớn hơn 0 (tối đa 7 chữ số thập phân).`,
                            }));
                          }
                        }}
                        aria-invalid={Boolean(fieldErrors.amountAsset)}
                        aria-describedby={fieldErrors.amountAsset ? "deal-amount-error" : undefined}
                        placeholder={`Nhập số ${escrowAsset} (VD: 100)`}
                        className={cn(
                          "font-mono-tabular text-base font-bold",
                          fieldErrors.amountAsset && "border-vpay-danger focus-visible:ring-vpay-danger"
                        )}
                      />
                      {fieldErrors.amountAsset && (
                        <p id="deal-amount-error" role="alert" className="text-xs font-medium text-vpay-danger">
                          {fieldErrors.amountAsset}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-1.5">
                        {["10", "25", "50", "100", "250"].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setAmountAssetInput(preset);
                              setFieldErrors((p) => ({ ...p, amountAsset: "" }));
                            }}
                            className="min-h-9 rounded bg-surface-low px-2.5 py-1 font-mono-tabular text-[11px] font-semibold text-vpay-muted hover:bg-surface-container hover:text-vpay-ink"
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
                      inputMode="numeric"
                      value={quantityInput}
                      onChange={(e) => {
                        setQuantityInput(e.target.value);
                        if (fieldErrors.quantity) setFieldErrors((p) => ({ ...p, quantity: "" }));
                      }}
                      onBlur={() => {
                        if (!parsedQuantity) {
                          setFieldErrors((p) => ({
                            ...p,
                            quantity: "Số lượng phải là số nguyên lớn hơn hoặc bằng 1.",
                          }));
                        }
                      }}
                      aria-invalid={Boolean(fieldErrors.quantity)}
                      aria-describedby={fieldErrors.quantity ? "deal-qty-error" : undefined}
                      placeholder="1"
                      className={cn(
                        "font-mono-tabular",
                        fieldErrors.quantity && "border-vpay-danger focus-visible:ring-vpay-danger"
                      )}
                    />
                    {fieldErrors.quantity && (
                      <p id="deal-qty-error" role="alert" className="text-xs font-medium text-vpay-danger">
                        {fieldErrors.quantity}
                      </p>
                    )}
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
                    onChange={(e) => {
                      setCondition(e.target.value);
                      if (fieldErrors.condition) setFieldErrors((p) => ({ ...p, condition: "" }));
                    }}
                    onBlur={() => {
                      if (!condition.trim()) {
                        setFieldErrors((p) => ({ ...p, condition: "Vui lòng nhập tình trạng sản phẩm." }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.condition)}
                    placeholder="VD: Mới 100% nguyên seal / 99% nguyên zin..."
                    className={cn(fieldErrors.condition && "border-vpay-danger focus-visible:ring-vpay-danger")}
                  />
                  {fieldErrors.condition && (
                    <p role="alert" className="text-xs font-medium text-vpay-danger">
                      {fieldErrors.condition}
                    </p>
                  )}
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
                    onChange={(e) => {
                      setDescription(e.target.value);
                      if (fieldErrors.description) setFieldErrors((p) => ({ ...p, description: "" }));
                    }}
                    onBlur={() => {
                      if (!description.trim()) {
                        setFieldErrors((p) => ({ ...p, description: "Vui lòng nhập mô tả chi tiết sản phẩm." }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.description)}
                    placeholder="Ghi rõ thông số kỹ thuật, số serial/IMEI, phụ kiện đi kèm..."
                    className={cn(fieldErrors.description && "border-vpay-danger focus-visible:ring-vpay-danger")}
                  />
                  {fieldErrors.description && (
                    <p role="alert" className="text-xs font-medium text-vpay-danger">
                      {fieldErrors.description}
                    </p>
                  )}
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
                    onChange={(e) => {
                      setCommitments(e.target.value);
                      if (fieldErrors.commitments) setFieldErrors((p) => ({ ...p, commitments: "" }));
                    }}
                    onBlur={() => {
                      if (!commitments.trim()) {
                        setFieldErrors((p) => ({ ...p, commitments: "Vui lòng nhập cam kết của người bán." }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.commitments)}
                    placeholder="VD: Máy nguyên bản chưa qua sửa chữa, hậu kiểm lỗi trong 72 giờ..."
                    className={cn(fieldErrors.commitments && "border-vpay-danger focus-visible:ring-vpay-danger")}
                  />
                  {fieldErrors.commitments && (
                    <p role="alert" className="text-xs font-medium text-vpay-danger">
                      {fieldErrors.commitments}
                    </p>
                  )}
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
                    onChange={(e) => {
                      setReturnTerms(e.target.value);
                      if (fieldErrors.returnTerms) setFieldErrors((p) => ({ ...p, returnTerms: "" }));
                    }}
                    onBlur={() => {
                      if (!returnTerms.trim()) {
                        setFieldErrors((p) => ({ ...p, returnTerms: "Vui lòng nhập điều kiện trả hàng." }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.returnTerms)}
                    className={cn(fieldErrors.returnTerms && "border-vpay-danger focus-visible:ring-vpay-danger")}
                  />
                  {fieldErrors.returnTerms && (
                    <p role="alert" className="text-xs font-medium text-vpay-danger">
                      {fieldErrors.returnTerms}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <DurationInput
                    id="deal-inspection"
                    label={`Thời gian ${TERMS.INSPECTION.toLowerCase()}`}
                    seconds={inspectionSec}
                    onSecondsChange={(sec) => {
                      setInspectionSec(sec);
                      if (fieldErrors.inspection) setFieldErrors((p) => ({ ...p, inspection: "" }));
                    }}
                    error={fieldErrors.inspection}
                    onBlurValidate={() => {
                      if (inspectionSec < 3600) {
                        setFieldErrors((p) => ({
                          ...p,
                          inspection: `Thời gian ${TERMS.INSPECTION.toLowerCase()} tối thiểu là 1 giờ.`,
                        }));
                      }
                    }}
                  />

                  <DurationInput
                    id="deal-ship"
                    label="Hạn gửi hàng"
                    seconds={shipWindowSec}
                    onSecondsChange={(sec) => {
                      setShipWindowSec(sec);
                      if (fieldErrors.shipWindow) setFieldErrors((p) => ({ ...p, shipWindow: "" }));
                    }}
                    error={fieldErrors.shipWindow}
                    onBlurValidate={() => {
                      if (shipWindowSec < 3600) {
                        setFieldErrors((p) => ({
                          ...p,
                          shipWindow: "Hạn gửi hàng tối thiểu là 1 giờ.",
                        }));
                      }
                    }}
                  />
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
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="text-xs text-vpay-muted">Sản phẩm</div>
                      <div className="text-base font-bold text-vpay-ink">
                        {title} (SL: {parsedQuantity ?? 1})
                      </div>
                    </div>
                    {pricingMode === "VND_QUOTED" && parsedVnd ? (
                      <div className="text-right">
                        <div className="font-mono-tabular text-lg font-bold text-vpay-ink">
                          {formatVndInteger(parsedVnd)}
                        </div>
                        <div className="text-xs font-medium text-vpay-emerald-deep">
                          {estimatedUsdcMinor
                            ? `Ước tính ~${formatAssetFromBaseUnits(estimatedUsdcMinor, "USDC", { showUnit: true })} (khóa tỷ giá khi mua)`
                            : "Ký quỹ bằng USDC (khóa tỷ giá khi mua)"}
                        </div>
                      </div>
                    ) : (
                      parsedMinor && (
                        <EscrowAmount
                          amount={parsedMinor}
                          asset={escrowAsset}
                          indicativeFxRate={indicativeFx?.fxRateNum}
                          indicativeFxDen={indicativeFx?.fxRateDen}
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
                        0 {escrowAsset}
                      </span>
                    </div>
                    <div>
                      <span className="text-vpay-muted">Phí mạng Stellar: </span>
                      <span className="font-medium text-vpay-ink">
                        ~0,1 XLM / lệnh (trả riêng)
                      </span>
                    </div>
                    <div>
                      <span className="text-vpay-muted">{TERMS.INSPECTION}: </span>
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
                    {pricingMode === "VND_QUOTED" && policy?.fx && (
                      <>
                        <div>
                          <span className="text-vpay-muted">Chênh lệch tỷ giá (FX spread): </span>
                          <span className="font-mono-tabular font-medium text-vpay-ink">
                            {(policy.fx.spreadBps / 100).toFixed(2)}% (trượt tối đa {(policy.fx.maxSlippageBps / 100).toFixed(2)}%)
                          </span>
                        </div>
                        {policy.fx.vndPerUsdc && (
                          <div>
                            <span className="text-vpay-muted">Tỷ giá tham khảo: </span>
                            <span className="font-mono-tabular font-medium text-vpay-ink">
                              1 USDC ≈ {policy.fx.vndPerUsdc} ₫ (giữ {policy.fx.quoteTtlSeconds} giây)
                            </span>
                          </div>
                        )}
                      </>
                    )}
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
                  <div className="space-y-3 rounded-lg border border-border p-4">
                    <p className="text-sm font-semibold">Ví nhận tiền của giao dịch</p>
                    {availableWallets.length > 1 ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="wizard-wallet-select">Chọn ví đã liên kết</Label>
                        <Select
                          value={payoutWallet ?? ""}
                          onValueChange={(val) => setChosenWallet(val)}
                        >
                          <SelectTrigger id="wizard-wallet-select">
                            <SelectValue placeholder="Chọn ví nhận tiền" />
                          </SelectTrigger>
                          <SelectContent>
                            {availableWallets.map((addr) => (
                              <SelectItem key={addr} value={addr}>
                                {truncateMiddle(addr, 10, 8)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : (
                      payoutWallet && (
                        <p className="break-all font-mono-tabular text-xs font-medium text-vpay-ink">
                          {payoutWallet}
                        </p>
                      )
                    )}
                    <p className="text-xs text-vpay-muted">
                      Chọn tài khoản trong {TERMS.VARIAL_WALLET}. Bạn có thể liên kết hoặc đổi sang ví khác.
                    </p>
                    <Button type="button" variant="outline" disabled={choosingWallet || submitting || enablingTrustline} onClick={() => void handleChooseWallet()}>
                      <WalletCards className="h-4 w-4" />
                      {choosingWallet ? "Đang kết nối Varial…" : payoutWallet ? "Đổi / liên kết ví khác" : `Chọn ${TERMS.VARIAL_WALLET}`}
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
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-vpay-muted">Giá trị ký quỹ</span>
              {pricingMode === "VND_QUOTED" ? (
                parsedVnd ? (
                  <div className="text-right">
                    <div className="font-mono-tabular text-lg font-bold text-vpay-ink">
                      {formatVndInteger(parsedVnd)}
                    </div>
                    <div className="text-[11px] font-medium text-vpay-emerald-deep">
                      {estimatedUsdcMinor
                        ? `~${formatAssetFromBaseUnits(estimatedUsdcMinor, "USDC", { showUnit: true })} (khóa khi mua)`
                        : "Quy đổi USDC khi thanh toán"}
                    </div>
                  </div>
                ) : (
                  <span className="font-medium text-vpay-muted">
                    Chưa nhập số tiền
                  </span>
                )
              ) : parsedMinor ? (
                <EscrowAmount
                  amount={parsedMinor}
                  asset={escrowAsset}
                  indicativeFxRate={indicativeFx?.fxRateNum}
                  indicativeFxDen={indicativeFx?.fxRateDen}
                  size="lg"
                  className="items-end"
                />
              ) : (
                <span className="font-medium text-vpay-muted">
                  Chưa nhập số tiền
                </span>
              )}
            </div>

            <div className="space-y-2 rounded-lg bg-surface-low p-3">
              <div className="flex justify-between gap-2">
                <span className="text-vpay-muted">Tài sản ký quỹ</span>
                <span className="font-mono-tabular font-semibold text-vpay-ink">
                  {escrowAsset === "USDC" ? "USDC" : "XLM (Hệ cũ)"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-vpay-muted">Phí nền tảng VPay</span>
                <span className="font-mono-tabular font-semibold text-vpay-emerald">
                  0 {escrowAsset}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-vpay-muted">Phí mạng Stellar</span>
                <span className="font-semibold text-vpay-ink">
                  ~0,1 XLM / lệnh
                </span>
              </div>
              {pricingMode === "VND_QUOTED" && policy?.fx && (
                <>
                  <div className="flex justify-between gap-2">
                    <span className="text-vpay-muted">Chênh lệch tỷ giá (Spread)</span>
                    <span className="font-mono-tabular font-semibold text-vpay-ink">
                      {(policy.fx.spreadBps / 100).toFixed(2)}%
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-vpay-muted">Biên độ trượt tối đa</span>
                    <span className="font-mono-tabular font-semibold text-vpay-ink">
                      {(policy.fx.maxSlippageBps / 100).toFixed(2)}%
                    </span>
                  </div>
                  {policy.fx.vndPerUsdc && (
                    <div className="flex justify-between gap-2">
                      <span className="text-vpay-muted">Tỷ giá tham khảo</span>
                      <span className="font-mono-tabular font-semibold text-vpay-ink">
                        1 USDC ≈ {policy.fx.vndPerUsdc} ₫
                      </span>
                    </div>
                  )}
                </>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-vpay-muted">Hạn {TERMS.INSPECTION.toLowerCase()}</span>
                <span className="font-semibold text-vpay-ink">
                  {formatDurationVi(inspectionSec)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-vpay-muted">Hạn gửi hàng</span>
                <span className="font-semibold text-vpay-ink">
                  {formatDurationVi(shipWindowSec)}
                </span>
              </div>
              {policy && (
                <div className="flex justify-between gap-2">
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
                <strong className="text-vpay-ink">Đã ký quỹ</strong>.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <ConfirmActionDialog
        open={confirmTrustlineOpen}
        onOpenChange={setConfirmTrustlineOpen}
        tone="financial"
        title="Kích hoạt ví nhận USDC"
        description={`Mở ${TERMS.VARIAL_WALLET} để bật trustline nhận USDC cho giao dịch này.`}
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
