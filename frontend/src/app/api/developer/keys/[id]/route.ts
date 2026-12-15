import { NextRequest, NextResponse } from "next/server";
import { proxyJson, telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";

const KEY_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!KEY_ID_RE.test(id)) {
    return NextResponse.json(
      { error: "Invalid API key identifier" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  return proxyJson(req, `${telemetryAuthBaseUrl()}/v1/developer/keys/${encodeURIComponent(id)}`, {
    forwardCookies: true,
    cacheControl: "no-store",
  });
}
