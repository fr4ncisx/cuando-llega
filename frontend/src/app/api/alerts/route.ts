import { NextRequest } from "next/server";
import { pickAllowedSearchParams, proxyJson, transitBaseUrl } from "@/infrastructure/bff/proxy";

export async function GET(req: NextRequest) {
  const suffix = pickAllowedSearchParams(req.nextUrl.searchParams, ["origin"]);
  return proxyJson(req, `${transitBaseUrl()}/v1/alerts${suffix}`, {
    cacheControl: "public, max-age=5",
  });
}
