import { NextRequest } from "next/server";
import { proxyJson, telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return proxyJson(req, `${telemetryAuthBaseUrl()}/v1/developer/challenge`, {
    forwardCookies: false,
    cacheControl: "no-store",
  });
}
