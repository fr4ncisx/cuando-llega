import { NextRequest } from "next/server";
import { proxyJson, telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return proxyJson(req, `${telemetryAuthBaseUrl()}/v1/admin/abuse/accounts/${encodeURIComponent(id)}/unsuspend`, {
    forwardCookies: true,
    cacheControl: "no-store",
  });
}
