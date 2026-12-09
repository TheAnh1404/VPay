import { createHmac } from "node:crypto";
import { digest, equal, insist, now } from "./common.mjs";

const SCALE = 10_000_000n;
const RATE_DEN = 10000n; // 0.0001 VND precision for rate storage

let customFetcher = null;

export function setFxFetcher(fn) {
  customFetcher = fn;
}

export function resetFxFetcher() {
  customFetcher = null;
}

export function fxConfig() {
  const mode = process.env.VPAY_FX_MODE?.trim() === "live" ? "live" : "demo";
  return {
    mode,
    quoteTtlSeconds: Number(process.env.VPAY_QUOTE_TTL_SECONDS || 120),
    spreadBps: Number(process.env.VPAY_FX_SPREAD_BPS || 50),
    maxSlippageBps: Number(process.env.VPAY_FX_MAX_SLIPPAGE_BPS || 200),
    maxStaleSeconds: Number(process.env.VPAY_FX_MAX_STALE_SECONDS || 30),
    maxUpstreamAgeSeconds: Number(
      process.env.VPAY_FX_MAX_UPSTREAM_AGE_SECONDS || 86400,
    ),
    maxDeviationBps: Number(process.env.VPAY_FX_MAX_DEVIATION_BPS || 150),
  };
}

function quoteSecret() {
  const quoteKey = process.env.VPAY_QUOTE_SECRET?.trim() || "";
  const workerKey = process.env.VPAY_WORKER_SECRET?.trim() || "";
  if (quoteKey.length >= 32) return quoteKey;
  if (workerKey.length >= 32) return workerKey;
  const isLiveOrProd =
    process.env.VPAY_FX_MODE?.trim() === "live" ||
    process.env.NODE_ENV?.trim() === "production";
  insist(
    !isLiveOrProd,
    503,
    "Chưa cấu hình khóa ký báo giá tỷ giá hợp lệ",
    "FX_UNAVAILABLE",
  );
  return quoteKey || workerKey || "vpay-testnet-dev-quote-secret-0123456789";
}

function tryParseRateToScaled(rateVal) {
  const s = String(rateVal ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [intPart, fracPart = ""] = s.split(".");
  const padded = (fracPart + "0000").slice(0, 4);
  const scaled = BigInt(intPart) * RATE_DEN + BigInt(padded);
  return scaled > 0n ? scaled : null;
}

function parseRateToScaled(rateVal) {
  const scaled = tryParseRateToScaled(rateVal);
  insist(scaled !== null, 503, "Tỷ giá FX không hợp lệ", "FX_UNAVAILABLE");
  return scaled;
}

export function formatRateDisplay(numStr, denStr) {
  const num = BigInt(numStr);
  const den = BigInt(denStr);
  const intPart = num / den;
  const rem = num % den;
  if (rem === 0n) return intPart.toString();
  const frac = ((rem * 100n) / den).toString().padStart(2, "0").replace(/0+$/, "");
  return frac ? `${intPart}.${frac}` : intPart.toString();
}

async function fetchLiveSources() {
  const t = now();
  const sources = [];
  const tasks = [
    (async () => {
      const res = await fetch("https://open.er-api.com/v6/latest/USD", {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) throw new Error("er-api status " + res.status);
      const data = await res.json();
      const vnd = data?.rates?.VND;
      if (typeof vnd !== "number" && typeof vnd !== "string")
        throw new Error("er-api missing VND");
      const updatedUnix = Number(data?.time_last_update_unix);
      return {
        name: "open-er-api",
        rate: String(vnd),
        fetchedAt:
          Number.isFinite(updatedUnix) && updatedUnix > 0
            ? Math.min(t, updatedUnix)
            : t,
        observedAt: t,
      };
    })(),
    (async () => {
      const res = await fetch(
        "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",
        { cache: "no-store", signal: AbortSignal.timeout(4000) },
      );
      if (!res.ok) throw new Error("currency-api status " + res.status);
      const data = await res.json();
      const vnd = data?.usd?.vnd;
      if (typeof vnd !== "number" && typeof vnd !== "string")
        throw new Error("currency-api missing VND");
      const parsedDateEnd =
        typeof data?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.date)
          ? Math.floor(Date.parse(data.date + "T23:59:59Z") / 1000)
          : NaN;
      return {
        name: "fawaz-currency-api",
        rate: String(vnd),
        fetchedAt: Number.isFinite(parsedDateEnd)
          ? Math.min(t, parsedDateEnd)
          : t,
        observedAt: t,
      };
    })(),
  ];
  const settled = await Promise.allSettled(tasks);
  for (const r of settled) {
    if (r.status === "fulfilled") sources.push(r.value);
  }
  return sources;
}

function demoSources() {
  const t = now();
  const base = process.env.VPAY_FX_DEMO_RATE?.trim() || "25450";
  return [
    { name: "demo-interbank-feed", rate: base, fetchedAt: t },
    { name: "demo-usdc-market-feed", rate: base, fetchedAt: t },
  ];
}

export async function fetchFxSnapshot() {
  const cfg = fxConfig();
  const t = now();
  let rawSources;
  if (customFetcher) {
    rawSources = await customFetcher();
  } else if (cfg.mode === "live") {
    rawSources = await fetchLiveSources();
  } else {
    rawSources = demoSources();
  }

  const valid = (Array.isArray(rawSources) ? rawSources : [])
    .filter((s) => s && typeof s.name === "string" && s.rate !== undefined)
    .map((s) => ({
      s,
      scaled: tryParseRateToScaled(s.rate),
    }))
    .filter(({ s, scaled }) => {
      if (scaled === null) return false;
      const observedAge = t - Number(s.observedAt ?? s.fetchedAt ?? 0);
      if (!(observedAge >= -5 && observedAge <= cfg.maxStaleSeconds)) {
        return false;
      }
      if (s.fetchedAt !== undefined && s.fetchedAt !== null) {
        const upstreamAge = t - Number(s.fetchedAt);
        if (!(upstreamAge >= -5 && upstreamAge <= cfg.maxUpstreamAgeSeconds)) {
          return false;
        }
      }
      return true;
    })
    .map(({ s, scaled }) => ({
      name: s.name,
      rate: String(s.rate),
      scaled,
      fetchedAt: Number(s.fetchedAt ?? t),
    }))
    .sort((a, b) => (a.scaled < b.scaled ? -1 : a.scaled > b.scaled ? 1 : 0));

  insist(
    valid.length >= 2,
    503,
    "Thiếu ít nhất 2 nguồn tỷ giá VND/USDC hợp lệ và còn hiệu lực",
    "FX_UNAVAILABLE",
  );

  const min = valid[0].scaled;
  const max = valid[valid.length - 1].scaled;
  const midIdx = Math.floor(valid.length / 2);
  const medianScaled =
    valid.length % 2 === 1
      ? valid[midIdx].scaled
      : (valid[midIdx - 1].scaled + valid[midIdx].scaled) / 2n;

  const deviationBps = ((max - min) * 10000n) / medianScaled;
  insist(
    deviationBps <= BigInt(cfg.maxDeviationBps),
    503,
    "Chênh lệch giữa các nguồn tỷ giá vượt ngưỡng an toàn",
    "FX_UNAVAILABLE",
  );

  return {
    fxRateNum: medianScaled.toString(),
    fxRateDen: RATE_DEN.toString(),
    fxRateDisplay: formatRateDisplay(medianScaled.toString(), RATE_DEN.toString()),
    spreadBps: cfg.spreadBps,
    sources: valid.map(({ name, rate, fetchedAt }) => ({ name, rate, fetchedAt })),
    fetchedAt: t,
    mode: cfg.mode,
  };
}

export function computeVndQuoteMath({ priceVnd, fxRateNum, fxRateDen, spreadBps }) {
  const vnd = BigInt(priceVnd);
  const num = BigInt(fxRateNum);
  const den = BigInt(fxRateDen);
  const spread = BigInt(spreadBps);
  insist(vnd > 0n && num > 0n && den > 0n && spread >= 0n, 400, "Tham số báo giá không hợp lệ");

  const rawNum = vnd * SCALE * den * (10000n + spread);
  const rawDen = num * 10000n;
  const rawUsdcMinor = rawNum / rawDen;
  const roundedUsdcMinor = (rawNum + rawDen - 1n) / rawDen;
  insist(
    roundedUsdcMinor >= 1n && roundedUsdcMinor <= 9223372036854775807n,
    400,
    "Số USDC sau quy đổi ngoài phạm vi",
  );
  return {
    rawUsdcMinor: rawUsdcMinor.toString(),
    roundedUsdcMinor: roundedUsdcMinor.toString(),
    roundingMode: "CEIL",
  };
}

export function computeIndicativeVnd(amountMinor, snapshot) {
  if (!snapshot || !amountMinor) return null;
  const minor = BigInt(amountMinor);
  const num = BigInt(snapshot.fxRateNum);
  const den = BigInt(snapshot.fxRateDen);
  const denom = SCALE * den;
  const vnd = (minor * num + denom / 2n) / denom;
  return vnd.toString();
}

export function computeQuoteBindingHash({
  termsHash,
  quoteId,
  escrowAsset,
  escrowIssuer,
  tokenContract,
  pricingMode,
  priceVnd,
  roundedUsdcMinor,
  expiresAt,
}) {
  return digest(
    JSON.stringify([
      termsHash,
      quoteId,
      escrowAsset,
      escrowIssuer ?? null,
      tokenContract ?? null,
      pricingMode,
      String(priceVnd),
      String(roundedUsdcMinor),
      Number(expiresAt),
    ]),
  );
}

export function signQuoteHmac(q) {
  const canonical = JSON.stringify([
    q.id,
    q.deal,
    Number(q.terms_version),
    q.terms_hash,
    q.binding_hash,
    String(q.price_vnd),
    String(q.fx_rate_num),
    String(q.fx_rate_den),
    Number(q.spread_bps),
    String(q.rounded_usdc_minor),
    Number(q.expires_at),
  ]);
  return createHmac("sha256", quoteSecret()).update(canonical).digest("hex");
}

export function verifyQuoteHmac(q) {
  return Boolean(q && equal(signQuoteHmac(q), q.hmac));
}
