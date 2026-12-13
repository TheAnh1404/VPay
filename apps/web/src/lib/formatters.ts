/**
 * Vietnamese locale formatting and pure-BigInt Stellar asset math utilities.
 * Both XLM and Stellar SAC USDC use 7 decimal places (10^7 base units).
 */

export const BASE_UNITS_PER_ASSET = 10_000_000n;
export const STROOPS_PER_XLM = BASE_UNITS_PER_ASSET;
export const MAX_BASE_UNITS = 9_223_372_036_854_775_807n;
export const MAX_STROOPS = MAX_BASE_UNITS;

export type EscrowAssetCode = "USDC" | "XLM";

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

function parseBigIntSafe(value: string | number | bigint | null | undefined): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return 0n;
    return BigInt(Math.trunc(value));
  }
  const clean = String(value ?? "0").trim();
  if (!/^-?\d+$/.test(clean)) return 0n;
  try {
    return BigInt(clean);
  } catch {
    return 0n;
  }
}

/**
 * Format integer base units (10^-7) for USDC SAC or XLM into Vietnamese-locale string.
 * Pure BigInt division/modulo — never converts to JS float.
 */
export function formatAssetFromBaseUnits(
  baseUnits: string | number | bigint | null | undefined,
  asset: EscrowAssetCode | string = "USDC",
  options?: { showUnit?: boolean; minDecimals?: number }
): string {
  const n = parseBigIntSafe(baseUnits);
  const negative = n < 0n;
  const abs = negative ? -n : n;
  const whole = abs / BASE_UNITS_PER_ASSET;
  const rawTail = (abs % BASE_UNITS_PER_ASSET).toString().padStart(7, "0");
  const minDecimals =
    options?.minDecimals ?? (asset === "USDC" ? 2 : 0);

  let trimmedTail = rawTail.replace(/0+$/, "");
  if (minDecimals > 0 && trimmedTail.length < minDecimals) {
    trimmedTail = trimmedTail.padEnd(minDecimals, "0");
  }

  const formatted =
    (negative ? "-" : "") +
    whole.toLocaleString("vi-VN") +
    (trimmedTail ? `,${trimmedTail}` : "");

  return options?.showUnit ? `${formatted} ${asset}` : formatted;
}

/**
 * Format integer base units into a canonical ungrouped ASCII decimal string
 * (e.g. "1234.5" or "1000") suitable for form inputs. Never emits locale
 * thousands separators, preventing 1000x parse bugs.
 */
export function formatBaseUnitsInput(
  baseUnits: string | number | bigint | null | undefined
): string {
  const n = parseBigIntSafe(baseUnits);
  const negative = n < 0n;
  const abs = negative ? -n : n;
  const whole = abs / BASE_UNITS_PER_ASSET;
  const tail = (abs % BASE_UNITS_PER_ASSET)
    .toString()
    .padStart(7, "0")
    .replace(/0+$/, "");
  return (negative ? "-" : "") + whole.toString() + (tail ? `.${tail}` : "");
}

/**
 * Format an asset decimal string (e.g. Horizon balance "125.5000000") into
 * Vietnamese-locale display text without float conversion.
 */
export function formatAssetDecimal(
  amountDecimal: string | number | null | undefined,
  asset: EscrowAssetCode | string = "XLM",
  options?: { showUnit?: boolean; minDecimals?: number }
): string {
  const raw = String(amountDecimal ?? "0").trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) {
    return options?.showUnit ? `0 ${asset}` : "0";
  }
  const negative = raw.startsWith("-");
  const unsigned = negative ? raw.slice(1) : raw;
  const [wholePart = "0", fracPart = ""] = unsigned.split(".");
  const wholeNum = parseBigIntSafe(wholePart);
  const minDecimals = options?.minDecimals ?? (asset === "USDC" ? 2 : 0);

  let trimmedFrac = fracPart.slice(0, 7).replace(/0+$/, "");
  if (minDecimals > 0 && trimmedFrac.length < minDecimals) {
    trimmedFrac = trimmedFrac.padEnd(minDecimals, "0");
  }

  const formatted =
    (negative ? "-" : "") +
    wholeNum.toLocaleString("vi-VN") +
    (trimmedFrac ? `,${trimmedFrac}` : "");
  return options?.showUnit ? `${formatted} ${asset}` : formatted;
}

/**
 * Parse a human-entered decimal string (dot or comma decimal separator, up to 7 decimals)
 * into canonical integer base-unit string using BigInt.
 */
export function parseAssetToBaseUnits(
  text: string,
  asset: EscrowAssetCode | string = "USDC"
): string {
  const trimmed = text.trim();
  const m = /^(\d+)(?:[.,](\d{1,7}))?$/.exec(trimmed);
  if (!m) {
    throw new Error(`Nhập số ${asset} hợp lệ với tối đa 7 chữ số thập phân.`);
  }
  const n =
    BigInt(m[1]) * BASE_UNITS_PER_ASSET + BigInt((m[2] || "").padEnd(7, "0"));
  if (n > MAX_BASE_UNITS) {
    throw new Error(`Số ${asset} vượt giới hạn của Stellar.`);
  }
  return String(n);
}

/**
 * Format stroops (1 XLM = 10^7 stroops) into a Vietnamese-locale XLM string.
 */
export function formatXlmFromStroops(
  stroopsValue: string | number | bigint | null | undefined,
  options?: { showUnit?: boolean }
): string {
  return formatAssetFromBaseUnits(stroopsValue, "XLM", {
    showUnit: options?.showUnit,
    minDecimals: 0,
  });
}

/**
 * Format an XLM decimal string (e.g. from Horizon `/api/v1/wallet`) into
 * Vietnamese-locale display text.
 */
export function formatXlmAmount(
  amountXlm: string | number | null | undefined,
  options?: { showUnit?: boolean }
): string {
  return formatAssetDecimal(amountXlm, "XLM", {
    showUnit: options?.showUnit,
    minDecimals: 0,
  });
}

/**
 * Parse a human-entered XLM decimal string (dot or comma) into stroops.
 */
export function parseXlmToStroops(text: string): string {
  return parseAssetToBaseUnits(text, "XLM");
}

/**
 * Format an integer VND amount (string, bigint, or number) using vi-VN grouping.
 */
export function formatVndInteger(
  amountVnd: string | number | bigint | null | undefined,
  options?: { showUnit?: boolean; compact?: boolean }
): string {
  const showUnit = options?.showUnit ?? true;
  const n = parseBigIntSafe(amountVnd);
  if (options?.compact && (n >= 1_000_000n || n <= -1_000_000n)) {
    const tenths = (n * 10n) / 1_000_000n;
    const whole = tenths / 10n;
    const rem = tenths < 0n ? -tenths % 10n : tenths % 10n;
    const formatted =
      rem === 0n
        ? whole.toLocaleString("vi-VN")
        : `${whole.toLocaleString("vi-VN")},${rem.toString()}`;
    return showUnit ? `${formatted} triệu ₫` : `${formatted} triệu`;
  }
  const formatted = n.toLocaleString("vi-VN");
  return showUnit ? `${formatted} ₫` : formatted;
}

/**
 * Parse an integer VND input string (supports `2500000`, `2.500.000`, `2,500,000`,
 * or space-grouped thousands) into canonical integer decimal string.
 */
export function parseVndInteger(text: string): string {
  const cleaned = text.trim().replace(/[₫đ]\s*$/i, "").replace(/\s+/g, "");
  const validPlain = /^\d+$/.test(cleaned);
  const validGrouped =
    /^\d{1,3}(?:\.\d{3})+$/.test(cleaned) ||
    /^\d{1,3}(?:,\d{3})+$/.test(cleaned);

  if (!validPlain && !validGrouped) {
    throw new Error(
      "Nhập số tiền VND nguyên (ví dụ: 2.500.000 hoặc 2500000, không có số lẻ)."
    );
  }
  const digits = cleaned.replace(/[.,]/g, "");
  const n = BigInt(digits);
  if (n <= 0n) {
    throw new Error("Số tiền VND phải lớn hơn 0.");
  }
  return n.toString();
}

/**
 * Pure BigInt conversion: base units (10^-7) -> indicative integer VND.
 * fxRateNum / fxRateDen = VND per 1 whole asset unit.
 */
export function computeVndFromBaseUnits(
  baseUnits: string | number | bigint | null | undefined,
  fxRateNum: string | number | bigint | null | undefined,
  fxRateDen: string | number | bigint | null | undefined = 1n
): string {
  const units = parseBigIntSafe(baseUnits);
  const num = parseBigIntSafe(fxRateNum);
  const den = parseBigIntSafe(fxRateDen);
  if (units <= 0n || num <= 0n || den <= 0n) return "0";
  return ((units * num) / (BASE_UNITS_PER_ASSET * den)).toString();
}

/**
 * Pure BigInt ceil conversion: integer VND -> estimated asset base units (10^-7).
 */
export function computeCeilBaseUnitsFromVnd(
  vndAmount: string | number | bigint | null | undefined,
  fxRateNum: string | number | bigint | null | undefined,
  fxRateDen: string | number | bigint | null | undefined = 1n
): string {
  const vnd = parseBigIntSafe(vndAmount);
  const num = parseBigIntSafe(fxRateNum);
  const den = parseBigIntSafe(fxRateDen);
  if (vnd <= 0n || num <= 0n || den <= 0n) return "0";
  const numerator = vnd * BASE_UNITS_PER_ASSET * den;
  return ((numerator + num - 1n) / num).toString();
}

/**
 * Format Unix seconds timestamp (from apps/api SQLite/Soroban) for vi-VN.
 */
export function formatUnixTimestampVi(unixSeconds: number): string {
  if (!unixSeconds || unixSeconds <= 0) return "—";
  return DATETIME_VI_FORMATTER.format(new Date(unixSeconds * 1000));
}

export function formatRelativeUnixVi(unixSeconds: number): string {
  if (!unixSeconds || unixSeconds <= 0) return "—";
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diffSec < 45) return "Vừa xong";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`;
  if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)} ngày trước`;
  return formatUnixTimestampVi(unixSeconds);
}

export function getNotificationDateGroup(
  unixSeconds: number
): "Hôm nay" | "Hôm qua" | "7 ngày qua" | "Trước đó" {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 86_400_000;
  const startWeek = startToday - 6 * 86_400_000;
  const ms = unixSeconds * 1000;
  if (ms >= startToday) return "Hôm nay";
  if (ms >= startYesterday) return "Hôm qua";
  if (ms >= startWeek) return "7 ngày qua";
  return "Trước đó";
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
  amount: number | string | bigint,
  options?: { showUnit?: boolean; compact?: boolean }
): string {
  if (typeof amount === "number") {
    return formatVndInteger(Math.round(amount), options);
  }
  return formatVndInteger(amount, options);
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
