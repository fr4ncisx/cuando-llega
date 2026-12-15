import { NextRequest } from "next/server";
import { proxyJson, transitBaseUrl } from "@/infrastructure/bff/proxy";

export async function GET(req: NextRequest) {
  const search = req.nextUrl.searchParams.toString();
  const suffix = search ? `?${search}` : "";
  return proxyJson(req, `${transitBaseUrl()}/v1/arrivals${suffix}`, {
    cacheControl: "public, max-age=5",
  });
}
