import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "content-encoding",
  "content-length",
]);

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

/**
 * In local non-production development only, normalize a genuine same-origin
 * loopback alias (e.g., browser opened at http://127.0.0.1:3000 while backend
 * VPAY_ORIGIN expects http://localhost:3000 on the exact same protocol & port).
 *
 * Security invariant: NEVER rewrite Origin in production, NEVER rewrite when
 * targeting a non-loopback API, and NEVER rewrite cross-origin requests
 * (incoming Origin must strictly match this Next.js server's Host origin and
 * Sec-Fetch-Site, if present, must be "same-origin").
 */
function normalizeDevLoopbackOrigin(
  req: NextRequest,
  reqUrl: URL,
  apiOrigin: string
): string | null {
  if (process.env.NODE_ENV === "production") return null;

  const incomingOrigin = req.headers.get("origin");
  if (!incomingOrigin) return null;

  const secFetchSite = req.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin") return null;

  try {
    const targetUrl = new URL(apiOrigin);
    if (!isLoopbackHost(targetUrl.hostname)) return null;

    const hostHeader = req.headers.get("host");
    const serverOrigin = hostHeader
      ? new URL(`${reqUrl.protocol}//${hostHeader}`).origin
      : reqUrl.origin;
    if (incomingOrigin !== serverOrigin) return null;

    const incomingUrl = new URL(incomingOrigin);
    const expectedUrl = new URL(
      process.env.VPAY_ORIGIN?.trim() || "http://localhost:3000"
    );

    if (
      isLoopbackHost(incomingUrl.hostname) &&
      isLoopbackHost(expectedUrl.hostname) &&
      incomingUrl.protocol === expectedUrl.protocol &&
      incomingUrl.port === expectedUrl.port &&
      incomingUrl.origin !== expectedUrl.origin
    ) {
      return expectedUrl.origin;
    }
  } catch {
    return null;
  }

  return null;
}

function getCandidateOrigins(incomingOrigin: string): string[] {
  const configured = process.env.VPAY_API_ORIGIN?.trim().replace(/\/+$/, "");
  const candidates: string[] = [];

  if (configured) {
    candidates.push(configured);
    try {
      const parsed = new URL(configured);
      if (parsed.hostname === "localhost") {
        const ipv4 = new URL(configured);
        ipv4.hostname = "127.0.0.1";
        candidates.push(ipv4.origin);
      } else if (parsed.hostname === "127.0.0.1") {
        const local = new URL(configured);
        local.hostname = "localhost";
        candidates.push(local.origin);
      }
    } catch {
      // Ignore malformed URL; fetch will reject and return 503 JSON below.
    }
  } else {
    candidates.push("http://127.0.0.1:4000", "http://localhost:4000");
  }

  return [...new Set(candidates)].filter((origin) => origin !== incomingOrigin);
}

async function proxy(
  req: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
): Promise<Response> {
  const { path = [] } = await context.params;
  const cleanSegments = path.filter(Boolean);
  const targetPath =
    cleanSegments.length > 0
      ? `/api/v1/${cleanSegments.map((s) => encodeURIComponent(s)).join("/")}`
      : "/api/v1";

  const reqUrl = new URL(req.url);
  const origins = getCandidateOrigins(reqUrl.origin);
  if (origins.length === 0) {
    return Response.json(
      { error: "Cấu hình VPAY_API_ORIGIN không hợp lệ (trùng origin web)." },
      { status: 502, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_REQUEST_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const body = hasBody ? await req.arrayBuffer() : undefined;

  let upstream: Response | null = null;
  let lastError: unknown = null;

  for (const apiOrigin of origins) {
    try {
      const forwardHeaders = new Headers(headers);
      const normalizedOrigin = normalizeDevLoopbackOrigin(
        req,
        reqUrl,
        apiOrigin
      );
      if (normalizedOrigin) {
        forwardHeaders.set("origin", normalizedOrigin);
      }

      upstream = await fetch(`${apiOrigin}${targetPath}${reqUrl.search}`, {
        method: req.method,
        headers: forwardHeaders,
        body: hasBody && body && body.byteLength > 0 ? body : undefined,
        redirect: "manual",
        cache: "no-store",
        signal: req.signal,
      });
      break;
    } catch (error) {
      lastError = error;
    }
  }

  if (!upstream) {
    const detail =
      lastError instanceof Error ? lastError.message : "Connection failed";
    return Response.json(
      {
        error:
          "API backend (port 4000) chưa sẵn sàng. Hãy chạy `npm run dev:all` hoặc `npm run dev:api`.",
        detail,
      },
      { status: 503, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (!HOP_BY_HOP_RESPONSE_HEADERS.has(lower) && lower !== "set-cookie") {
      responseHeaders.append(key, value);
    }
  });

  const setCookies =
    typeof upstream.headers.getSetCookie === "function"
      ? upstream.headers.getSetCookie()
      : [];
  for (const cookie of setCookies) {
    responseHeaders.append("set-cookie", cookie);
  }

  return new Response(req.method === "HEAD" ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const OPTIONS = proxy;
export const HEAD = proxy;
