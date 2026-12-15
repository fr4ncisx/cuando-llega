import { NextRequest } from "next/server";
import { proxyJson, telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";

export async function GET(req: NextRequest) {
  const search = req.nextUrl.searchParams.toString();
  const suffix = search ? `?${search}` : "";
  return proxyJson(req, `${telemetryAuthBaseUrl()}/v1/admin/telemetry/peaks${suffix}`, {
    forwardCookies: true,
    cacheControl: "no-store",
  });
}
