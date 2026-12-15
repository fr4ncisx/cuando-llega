import { NextRequest } from "next/server";
import { pickAllowedSearchParams, proxyJson, telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";

export async function GET(req: NextRequest) {
  const suffix = pickAllowedSearchParams(req.nextUrl.searchParams, ["from", "to", "origin"]);
  return proxyJson(req, `${telemetryAuthBaseUrl()}/v1/admin/telemetry/peaks${suffix}`, {
    forwardCookies: true,
    cacheControl: "no-store",
  });
}
