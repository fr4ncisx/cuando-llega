import { NextRequest } from "next/server";
import { pickAllowedSearchParams, proxyJson, transitBaseUrl } from "@/infrastructure/bff/proxy";

export async function GET(req: NextRequest) {
  const suffix = pickAllowedSearchParams(req.nextUrl.searchParams, ["origin", "carrier", "mode", "limit"]);
  return proxyJson(req, `${transitBaseUrl()}/v1/arrivals${suffix}`, {
    cacheControl: "public, max-age=5",
  });
}
