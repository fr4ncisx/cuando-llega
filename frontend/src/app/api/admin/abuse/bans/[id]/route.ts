import { NextRequest, NextResponse } from "next/server";
import { proxyJson, telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";

const RESOURCE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!RESOURCE_ID_RE.test(id)) {
    return NextResponse.json(
      { code: "invalid_id", message: "invalid ban identifier" },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }
  return proxyJson(req, `${telemetryAuthBaseUrl()}/v1/admin/abuse/bans/${encodeURIComponent(id)}`, {
    forwardCookies: true,
    cacheControl: "no-store",
  });
}
