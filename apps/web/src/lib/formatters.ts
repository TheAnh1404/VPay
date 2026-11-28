/**
 * Vietnamese locale formatting utilities for VPay XLM/stroop amounts,
 * Unix timestamps, durations, Stellar hashes, and legacy VND helpers.
 */

export const STROOPS_PER_XLM = 10_000_000n;
export const MAX_STROOPS = 9_223_372_036_854_775_807n;

const VND_NUMBER_FORMATTER = new Intl.NumberFormat("vi-VN", {
  maximumFractionDigits: 0,
});

const DATETIME_VI_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const DATE_VI_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export const DEFAULT_VND_PER_USDC = 25400;

/**
 * Format stroops (1 XLM = 10^7 stroops) into a Vietnamese-locale XLM string.
 */
export function formatXlmFromStroops(
  stroopsValue: string | number | bigint,
  options?: { showUnit?: boolean }
): string {
  let n: bigint;
  try {
    n = BigInt(stroopsValue ?? 0);
  } catch {
    n = 0n;
  }
  const negative = n < 0n;
  const abs = negative ? -n : n;
  const whole = abs / STROOPS_PER_XLM;
  const tail = (abs % STROOPS_PER_XLM)
    .toString()
    .padStart(7, "0")
    .replace(/0+$/, "");
  const formatted =
    (negative ? "-" : "") +
    whole.toLocaleString("vi-VN") +
    (tail ? "," + tail : "");
  return options?.showUnit ? `${formatted} XLM` : formatted;
}

/**
 * Format an XLM decimal string (e.g. from Horizon `/api/v1/wallet`) into
 * Vietnamese-locale display text.
 */
export function formatXlmAmount(
  amountXlm: string | number,
  options?: { showUnit?: boolean }
): string {
  const raw = String(amountXlm ?? "0").trim();
  const [wholePart = "0", fracPart = ""] = raw.split(".");
  const wholeNum = BigInt(wholePart.replace(/[^\d-]/g, "") || "0");
  const trimmedFrac = fracPart.replace(/0+$/, "");
  const formatted =
    wholeNum.toLocaleString("vi-VN") + (trimmedFrac ? `,${trimmedFrac}` : "");
  return options?.showUnit ? `${formatted} XLM` : formatted;
}

/**
 * Parse a human-entered XLM decimal string (dot or comma) into stroops.
 */
export function parseXlmToStroops(text: string): string {
  const m = /^(\d+)(?:[.,](\d{1,7}))?$/.exec(text.trim());
  if (!m) throw new Error("Nhập số XLM với tối đa 7 chữ số thập phân.");
  const n =
    BigInt(m[1]) * STROOPS_PER_XLM + BigInt((m[2] || "").padEnd(7, "0"));
  if (n > MAX_STROOPS) {
    throw new Error("Số XLM vượt giới hạn của Stellar.");
  }
  return String(n);
}

/**
 * Format Unix seconds timestamp (from apps/api SQLite/Soroban) for vi-VN.
 */
export function formatUnixTimestampVi(unixSeconds: number): string {
  if (!unixSeconds || unixSeconds <= 0) return "—";
  return DATETIME_VI_FORMATTER.format(new Date(unixSeconds * 1000));
}

export function formatDurationVi(seconds: number): string {
  if (!seconds || seconds <= 0) return "0 giây";
  if (seconds % 86400 === 0) return `${seconds / 86400} ngày`;
  if (seconds % 3600 === 0) return `${seconds / 3600} giờ`;
  if (seconds % 60 === 0) return `${seconds / 60} phút`;
  return `${seconds} giây`;
}

export function getUnixCountdownParts(deadlineUnixSeconds: number): {
  hours: number;
  minutes: number;
  seconds: number;
  expired: boolean;
  label: string;
} {
  const nowSec = Math.floor(Date.now() / 1000);
  const diffSec = deadlineUnixSeconds - nowSec;
  if (!deadlineUnixSeconds || diffSec <= 0) {
    return {
      hours: 0,
      minutes: 0,
      seconds: 0,
      expired: true,
      label: "00:00:00",
    };
  }
  const hours = Math.floor(diffSec / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    hours,
    minutes,
    seconds,
    expired: false,
    label: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
  };
}

export function formatVnd(
  amount: number,
  options?: { showUnit?: boolean; compact?: boolean }
): string {
  const showUnit = options?.showUnit ?? true;
  if (options?.compact && Math.abs(amount) >= 1_000_000) {
    const millions = amount / 1_000_000;
    const formatted = millions.toLocaleString("vi-VN", {
      maximumFractionDigits: 1,
    });
    return showUnit ? `${formatted} triệu ₫` : `${formatted} triệu`;
  }
  const formatted = VND_NUMBER_FORMATTER.format(Math.round(amount));
  return showUnit ? `${formatted} ₫` : formatted;
}

export function formatUsdcFromVnd(
  amountVnd: number,
  rate = DEFAULT_VND_PER_USDC
): string {
  const usdc = amountVnd / rate;
  return `${usdc.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} USDC`;
}

export function truncateMiddle(
  value: string,
  head = 6,
  tail = 4
): string {
  if (!value) return "";
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

export function formatDateTimeVi(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return DATETIME_VI_FORMATTER.format(date);
}

export function formatDateVi(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return DATE_VI_FORMATTER.format(date);
}

export function getCountdownParts(deadlineIso: string): {
  hours: number;
  minutes: number;
  seconds: number;
  expired: boolean;
  label: string;
} {
  const diffMs = new Date(deadlineIso).getTime() - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return {
      hours: 0,
      minutes: 0,
      seconds: 0,
      expired: true,
      label: "00:00:00",
    };
  }
  const totalSeconds = Math.floor(diffMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");

  return {
    hours,
    minutes,
    seconds,
    expired: false,
    label: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
  };
}

export function calculateEscrowFeeVnd(amountVnd: number): number {
  return Math.max(15000, Math.round(amountVnd * 0.015));
}
