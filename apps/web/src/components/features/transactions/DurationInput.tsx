"use client";

import React, { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDurationVi } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export interface DurationPreset {
  label: string;
  sec: number;
}

interface DurationInputProps {
  id: string;
  label: string;
  seconds: number;
  onSecondsChange: (seconds: number) => void;
  presets?: DurationPreset[];
  error?: string;
  onBlurValidate?: () => void;
  maxDays?: number;
}

const DEFAULT_PRESETS: DurationPreset[] = [
  { label: "24 giờ", sec: 86400 },
  { label: "48 giờ", sec: 172800 },
  { label: "72 giờ", sec: 259200 },
  { label: "7 ngày", sec: 604800 },
];

export function DurationInput({
  id,
  label,
  seconds,
  onSecondsChange,
  presets = DEFAULT_PRESETS,
  error,
  onBlurValidate,
  maxDays = 30,
}: DurationInputProps) {
  const [unit, setUnit] = useState<"hours" | "days">(() =>
    seconds >= 86400 && seconds % 86400 === 0 ? "days" : "hours"
  );
  const [rawText, setRawText] = useState<string>(() => {
    if (!seconds || seconds <= 0) return "";
    const useDays = seconds >= 86400 && seconds % 86400 === 0;
    return String(useDays ? seconds / 86400 : Math.max(1, Math.round(seconds / 3600)));
  });

  // Sync when presets or external policy load updates `seconds`
  useEffect(() => {
    if (!seconds || seconds <= 0) return;
    const multiplier = unit === "days" ? 86400 : 3600;
    const expectedCurrent = Math.round((Number(rawText) || 0) * multiplier);
    if (expectedCurrent === seconds) return;
    if (seconds >= 86400 && seconds % 86400 === 0) {
      setUnit("days");
      setRawText(String(seconds / 86400));
    } else {
      setUnit("hours");
      setRawText(String(Math.max(1, Math.round(seconds / 3600))));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds]);

  const handleTextChange = (nextText: string) => {
    setRawText(nextText);
    const trimmed = nextText.trim();
    if (!trimmed) {
      onSecondsChange(0);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) {
      onSecondsChange(0);
      return;
    }
    const multiplier = unit === "days" ? 86400 : 3600;
    const nextSec = parsed * multiplier;
    if (nextSec > maxDays * 86400) {
      onSecondsChange(0);
      return;
    }
    onSecondsChange(nextSec);
  };

  const handleUnitChange = (nextUnit: "hours" | "days") => {
    if (nextUnit === unit) return;
    setUnit(nextUnit);
    if (!seconds || seconds <= 0) {
      setRawText("");
      return;
    }
    if (nextUnit === "days") {
      const days = Math.max(1, Math.round(seconds / 86400));
      setRawText(String(days));
      onSecondsChange(Math.min(maxDays, days) * 86400);
    } else {
      const hours = Math.max(1, Math.round(seconds / 3600));
      setRawText(String(hours));
      onSecondsChange(Math.min(maxDays * 24, hours) * 3600);
    }
  };

  const applyPreset = (sec: number) => {
    const useDays = sec >= 86400 && sec % 86400 === 0 && sec >= 5 * 86400;
    setUnit(useDays ? "days" : "hours");
    setRawText(String(useDays ? sec / 86400 : Math.round(sec / 3600)));
    onSecondsChange(sec);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={id}>
          {label} <span className="text-vpay-danger">*</span>
        </Label>
        <div
          role="group"
          aria-label={`Đơn vị cho ${label}`}
          className="inline-flex rounded-md border border-border bg-surface-low p-0.5 text-[11px]"
        >
          <button
            type="button"
            aria-pressed={unit === "hours"}
            onClick={() => handleUnitChange("hours")}
            className={cn(
              "min-h-9 rounded px-2.5 py-1 font-semibold transition-colors",
              unit === "hours"
                ? "bg-surface-lowest text-vpay-ink shadow-sm"
                : "text-vpay-muted hover:text-vpay-ink"
            )}
          >
            Giờ
          </button>
          <button
            type="button"
            aria-pressed={unit === "days"}
            onClick={() => handleUnitChange("days")}
            className={cn(
              "min-h-9 rounded px-2.5 py-1 font-semibold transition-colors",
              unit === "days"
                ? "bg-surface-lowest text-vpay-ink shadow-sm"
                : "text-vpay-muted hover:text-vpay-ink"
            )}
          >
            Ngày
          </button>
        </div>
      </div>

      <div className="relative flex items-center">
        <Input
          id={id}
          inputMode="numeric"
          value={rawText}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={onBlurValidate}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          placeholder={unit === "days" ? "VD: 3" : "VD: 72"}
          className={cn(
            "pr-14 font-mono-tabular",
            error && "border-vpay-danger focus-visible:ring-vpay-danger"
          )}
        />
        <span className="pointer-events-none absolute right-3 text-xs font-medium text-vpay-muted">
          {unit === "days" ? "ngày" : "giờ"}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-vpay-muted">
        <span>
          {seconds > 0 ? `Thời hạn: ${formatDurationVi(seconds)}` : "Chọn nhanh:"}
        </span>
        {presets.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => applyPreset(p.sec)}
            className={cn(
              "min-h-9 rounded px-2.5 py-1 font-semibold transition-colors",
              seconds === p.sec
                ? "bg-primary text-primary-foreground"
                : "bg-surface-low text-vpay-muted hover:bg-surface-container hover:text-vpay-ink"
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-vpay-danger">
          {error}
        </p>
      )}
    </div>
  );
}
