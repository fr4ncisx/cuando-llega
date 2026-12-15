import { NextRequest } from "next/server";
import { proxyJson, telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";

export async function GET(req: NextRequest) {
  return proxyJson(req, `${telemetryAuthBaseUrl()}/v1/admin/abuse/overview`, {
    forwardCookies: true,
    cacheControl: "no-store",
  });
}
