import { NextRequest } from "next/server";
import { proxyJson, telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return proxyJson(req, `${telemetryAuthBaseUrl()}/v1/admin/abuse/bans/${encodeURIComponent(id)}`, {
    forwardCookies: true,
    cacheControl: "no-store",
  });
}
