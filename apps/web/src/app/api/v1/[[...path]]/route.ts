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
      upstream = await fetch(`${apiOrigin}${targetPath}${reqUrl.search}`, {
        method: req.method,
        headers,
        body: hasBody && body && body.byteLength > 0 ? body : undefined,
        redirect: "manual",
        cache: "no-store",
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
