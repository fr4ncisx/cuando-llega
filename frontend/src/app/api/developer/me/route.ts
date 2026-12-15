import { NextRequest } from "next/server";
import { proxyJson, telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";

export async function GET(req: NextRequest) {
  return proxyJson(req, `${telemetryAuthBaseUrl()}/v1/developer/me`, {
    forwardCookies: true,
    cacheControl: "no-store",
  });
}
