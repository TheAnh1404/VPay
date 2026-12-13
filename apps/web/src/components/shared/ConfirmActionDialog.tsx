"use client";

import React, { useEffect, useId, useState } from "react";
import { AlertTriangle, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

export interface ConfirmActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  tone?: "default" | "destructive" | "financial";
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  acknowledgeLabel?: string;
  children?: React.ReactNode;
}

const TONE_META = {
  default: {
    icon: ShieldCheck,
    iconWrap: "border-border bg-surface-low text-vpay-ink",
    bannerClass: "",
    buttonVariant: "default" as const,
  },
  destructive: {
    icon: AlertTriangle,
    iconWrap: "border-vpay-danger/30 bg-vpay-danger-soft text-vpay-danger",
    bannerClass: "border-vpay-danger/25 bg-vpay-danger-soft/35",
    buttonVariant: "destructive" as const,
  },
  financial: {
    icon: ShieldAlert,
    iconWrap: "border-vpay-emerald/30 bg-vpay-emerald/10 text-vpay-emerald-deep",
    bannerClass: "border-vpay-emerald/25 bg-surface-low",
    buttonVariant: "default" as const,
  },
} as const;

export function ConfirmActionDialog({
  open,
  onOpenChange,
  title,
  description,
  tone = "default",
  confirmLabel,
  cancelLabel = "Quay lại",
  busy = false,
  onConfirm,
  acknowledgeLabel,
  children,
}: ConfirmActionDialogProps): React.JSX.Element {
  const [acknowledged, setAcknowledged] = useState(false);
  const [internalBusy, setInternalBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const ackId = useId();

  useEffect(() => {
    setAcknowledged(false);
    setConfirmError(null);
    if (!open) {
      setInternalBusy(false);
    }
  }, [open]);

  const isBusy = busy || internalBusy;
  const canConfirm = !isBusy && (!acknowledgeLabel || acknowledged);
  const meta = TONE_META[tone];
  const Icon = meta.icon;

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setConfirmError(null);
    setInternalBusy(true);
    try {
      await onConfirm();
    } catch (err) {
      setConfirmError(
        errorMessage(err, "Không thể thực hiện thao tác. Vui lòng thử lại.")
      );
    } finally {
      setInternalBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (isBusy && !next) return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="text-left">
          <div className="flex items-start gap-3 pr-8">
            <span
              className={cn(
                "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border",
                meta.iconWrap
              )}
              aria-hidden="true"
            >
              <Icon className="h-5 w-5" />
            </span>
            <div className="min-w-0 space-y-1.5">
              <DialogTitle className="leading-snug">{title}</DialogTitle>
              {description ? (
                <DialogDescription className="leading-relaxed">
                  {description}
                </DialogDescription>
              ) : null}
            </div>
          </div>
        </DialogHeader>

        {tone === "financial" && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-50/80 px-3.5 py-2.5 text-xs font-medium text-amber-950">
            Thao tác này thực hiện chuyển tiền hoặc ghi nhận trạng thái trên sổ
            cái Stellar và không thể hoàn tác sau khi xác nhận.
          </div>
        )}

        {children ? (
          <div
            className={cn(
              "rounded-xl border p-3.5 text-sm",
              meta.bannerClass || "border-border bg-surface-low/60"
            )}
          >
            {children}
          </div>
        ) : null}

        {acknowledgeLabel ? (
          <label
            htmlFor={ackId}
            className="flex min-h-10 cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface-low/60 p-3 text-xs leading-relaxed text-vpay-ink transition-colors hover:bg-surface-low"
          >
            <Checkbox
              id={ackId}
              checked={acknowledged}
              onCheckedChange={(checked) => setAcknowledged(checked === true)}
              disabled={isBusy}
              className="mt-0.5"
            />
            <span className="select-none">{acknowledgeLabel}</span>
          </label>
        ) : null}

        {confirmError ? (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription className="text-xs">{confirmError}</AlertDescription>
          </Alert>
        ) : null}

        <DialogFooter className="gap-2 pt-1 sm:gap-2 sm:space-x-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isBusy}
            className="min-h-10"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={meta.buttonVariant}
            onClick={() => void handleConfirm()}
            disabled={!canConfirm}
            className="min-h-10"
          >
            {isBusy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                Đang xử lý...
              </>
            ) : (
              confirmLabel
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
