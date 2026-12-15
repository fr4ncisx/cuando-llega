import { NextRequest } from "next/server";
import { proxyJson, telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";

export async function POST(req: NextRequest) {
  return proxyJson(req, `${telemetryAuthBaseUrl()}/v1/admin/auth/verify-otp`, {
    forwardCookies: true,
    cacheControl: "no-store",
  });
}
