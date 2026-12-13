"use client";

import React, { useEffect, useId, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Info,
  Loader2,
  PlusCircle,
  RefreshCw,
  WalletCards,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TechDetails } from "@/components/shared/TechDetails";
import { errorMessage } from "@/lib/errors";
import { truncateMiddle } from "@/lib/formatters";
import type { LiveUser } from "@/types/vpay";
import { cn } from "@/lib/utils";

interface WalletSelectorCardProps {
  user: LiveUser;
  selectedWallet: string | null;
  onSelectWallet: (address: string) => void;
  onConnectWallet: (expectedAddress?: string) => Promise<string>;
  expectedWallet?: string | null;
  disabled?: boolean;
  assetCode?: string;
  context?: "join" | "checkout";
  className?: string;
}

export function WalletSelectorCard({
  user,
  selectedWallet,
  onSelectWallet,
  onConnectWallet,
  expectedWallet,
  disabled = false,
  assetCode = "USDC",
  context = "join",
  className,
}: WalletSelectorCardProps) {
  const headingId = useId();
  const isEmailUser = Boolean(user.email);
  const linkedWallets = useMemo(
    () =>
      user.wallets?.length
        ? user.wallets
        : user.address
          ? [user.address]
          : [],
    [user.wallets, user.address]
  );

  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [showConnectExplainer, setShowConnectExplainer] = useState(
    isEmailUser && linkedWallets.length === 0
  );

  // Keep selectedWallet valid when linkedWallets changes
  useEffect(() => {
    if (!isEmailUser) {
      if (user.address && selectedWallet !== user.address) {
        onSelectWallet(user.address);
      }
      return;
    }
    if (expectedWallet && linkedWallets.includes(expectedWallet)) {
      if (selectedWallet !== expectedWallet) {
        onSelectWallet(expectedWallet);
      }
      return;
    }
    if (
      (!selectedWallet || !linkedWallets.includes(selectedWallet)) &&
      linkedWallets.length > 0
    ) {
      onSelectWallet(linkedWallets[0]);
    }
  }, [
    isEmailUser,
    user.address,
    expectedWallet,
    linkedWallets,
    selectedWallet,
    onSelectWallet,
  ]);

  const handleTriggerConnect = async () => {
    setConnectError(null);
    setConnecting(true);
    try {
      const addr = await onConnectWallet(expectedWallet ?? undefined);
      onSelectWallet(addr);
      setShowConnectExplainer(false);
    } catch (err) {
      setConnectError(
        errorMessage(
          err,
          "Không thể kết nối ví Varial. Hãy kiểm tra tiện ích ví và thử lại."
        )
      );
    } finally {
      setConnecting(false);
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "space-y-3 rounded-xl border border-border bg-surface-low/60 p-4 text-xs",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id={headingId}
          className="flex items-center gap-2 text-sm font-bold text-vpay-ink"
        >
          <WalletCards className="h-4 w-4 text-vpay-emerald" aria-hidden="true" />
          <span>
            {isEmailUser
              ? "Chọn ví Varial để thực hiện giao dịch"
              : "Ví Varial sẽ dùng cho giao dịch này"}
          </span>
        </h3>
        {linkedWallets.length > 0 && (
          <Badge variant="emerald" className="font-mono-tabular">
            {linkedWallets.length} ví khả dụng
          </Badge>
        )}
      </div>

      {isEmailUser ? (
        linkedWallets.length > 0 ? (
          <div
            role="radiogroup"
            aria-labelledby={headingId}
            className="space-y-2"
          >
            {linkedWallets.map((address, idx) => {
              const isSelected = selectedWallet === address;
              return (
                <button
                  key={address}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={disabled || connecting}
                  onClick={() => {
                    onSelectWallet(address);
                    setConnectError(null);
                  }}
                  className={cn(
                    "flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                    isSelected
                      ? "border-primary bg-surface-lowest shadow-card ring-1 ring-primary/15"
                      : "border-border bg-surface-lowest/70 hover:bg-surface-lowest"
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                        isSelected
                          ? "border-primary bg-primary text-vpay-lime"
                          : "border-vpay-outline bg-surface"
                      )}
                    >
                      {isSelected && (
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-vpay-ink">
                          Ví liên kết #{idx + 1}
                        </span>
                        <code className="font-mono-tabular text-xs font-semibold text-vpay-emerald-deep">
                          {truncateMiddle(address, 6, 4)}
                        </code>
                      </div>
                      <p className="text-[11px] text-vpay-muted">
                        Đã xác minh quyền sở hữu trên tài khoản của bạn
                      </p>
                    </div>
                  </div>
                  {isSelected && (
                    <Badge variant="accent" className="shrink-0">
                      Đang chọn
                    </Badge>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <Alert variant="info">
            <Info className="h-4 w-4" />
            <AlertDescription className="text-xs leading-relaxed">
              Tài khoản email của bạn chưa liên kết ví Varial nào. Hãy kết nối
              một ví Varial để giữ chỗ và thanh toán {assetCode}.
            </AlertDescription>
          </Alert>
        )
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-surface-lowest px-3 py-2.5">
          <div className="flex items-center gap-2.5">
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-vpay-emerald"
              aria-hidden="true"
            />
            <div>
              <div className="font-semibold text-vpay-ink">
                Ví đang đăng nhập:{" "}
                <code className="font-mono-tabular text-vpay-emerald-deep">
                  {user.address ? truncateMiddle(user.address, 6, 4) : "—"}
                </code>
              </div>
              <p className="text-[11px] text-vpay-muted">
                Dùng trực tiếp ví này để ký và bảo vệ giao dịch
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Short "What will happen" explainer before any Varial popup */}
      <div className="rounded-lg border border-border bg-surface-lowest p-3 text-[11px] leading-relaxed text-vpay-muted">
        <p className="font-semibold text-vpay-ink">
          Điều gì sẽ xảy ra tiếp theo?
        </p>
        {context === "join" && isEmailUser && linkedWallets.length > 0 && !showConnectExplainer ? (
          <p className="mt-1">
            Khi bấm tiếp tục, hệ thống sẽ giữ chỗ giao dịch bằng ví{" "}
            <strong className="font-mono-tabular text-vpay-ink">
              {selectedWallet ? truncateMiddle(selectedWallet, 6, 4) : "đã chọn"}
            </strong>{" "}
            và chuyển sang bước kiểm tra số dư {assetCode} (chưa mở ví Varial và
            chưa trừ tiền).
          </p>
        ) : context === "join" && !isEmailUser && !showConnectExplainer ? (
          <p className="mt-1">
            Khi bấm tiếp tục, hệ thống sẽ giữ chỗ giao dịch cho ví của bạn và
            kiểm tra số dư {assetCode} trước khi mở ví Varial để bạn xác nhận
            ký quỹ.
          </p>
        ) : (
          <ul className="mt-1 list-disc space-y-1 pl-4">
            <li>
              Cửa sổ tiện ích <strong>ví Varial</strong> sẽ mở ra để bạn chọn
              tài khoản ví Stellar.
            </li>
            <li>
              Bạn ký xác nhận quyền sở hữu ví{" "}
              <strong>miễn phí, không mất tiền</strong> và không trừ số dư{" "}
              {assetCode}.
            </li>
            <li>
              Ví sau khi xác nhận sẽ được dùng để kiểm tra điều kiện và ký quỹ
              cho đơn này.
            </li>
          </ul>
        )}
      </div>

      {/* Connect new wallet / switch wallet action */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!showConnectExplainer ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || connecting}
            onClick={() => {
              setShowConnectExplainer(true);
              setConnectError(null);
            }}
            className="min-h-9"
          >
            {isEmailUser ? (
              <>
                <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Liên kết thêm ví Varial mới
              </>
            ) : (
              <>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Đổi sang ví Varial khác
              </>
            )}
          </Button>
        ) : (
          <div className="flex w-full flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={disabled || connecting}
              onClick={() => void handleTriggerConnect()}
              className="min-h-9"
            >
              {connecting ? (
                <>
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  Đang mở ví Varial...
                </>
              ) : (
                <>
                  <WalletCards className="h-3.5 w-3.5" aria-hidden="true" />
                  {isEmailUser
                    ? "Mở ví Varial để liên kết"
                    : "Mở ví Varial để đổi ví"}
                </>
              )}
            </Button>
            {linkedWallets.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={connecting}
                onClick={() => {
                  setShowConnectExplainer(false);
                  setConnectError(null);
                }}
                className="min-h-9"
              >
                Hủy
              </Button>
            )}
          </div>
        )}
      </div>

      {connectError && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="text-xs">{connectError}</AlertDescription>
        </Alert>
      )}

      {selectedWallet && (
        <TechDetails summary="Xem địa chỉ ví đầy đủ">
          <p className="font-mono-tabular break-all text-vpay-ink">
            {selectedWallet}
          </p>
        </TechDetails>
      )}
    </section>
  );
}
