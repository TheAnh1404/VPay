import { networkName } from "../lib/common.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    {
      service: "VPay API",
      ok: true,
      network: networkName(),
      apiBase: "/api/v1",
      health: "/api/v1/health",
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export const HEAD = GET;
