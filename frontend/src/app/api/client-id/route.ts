import { NextRequest } from "next/server";
import { proxyJson, telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return proxyJson(req, `${telemetryAuthBaseUrl()}/v1/clients/register`, {
    forwardCookies: false,
    cacheControl: "no-store",
  });
}
