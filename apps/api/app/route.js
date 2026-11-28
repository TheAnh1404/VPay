export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    {
      service: "VPay API",
      ok: true,
      network: "TESTNET",
      apiBase: "/api/v1",
      health: "/api/v1/health",
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export const HEAD = GET;
