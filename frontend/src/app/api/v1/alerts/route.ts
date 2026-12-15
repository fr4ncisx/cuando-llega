import { NextRequest, NextResponse } from "next/server";
import {
  authorizePublicApi,
  forwardPublicTransit,
  PUBLIC_API_CORS_HEADERS,
  publicOptionsResponse,
  validateAlertsQuery,
} from "@/infrastructure/bff/public-api";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return publicOptionsResponse();
}

export async function GET(req: NextRequest) {
  const queryError = validateAlertsQuery(req);
  if (queryError) {
    return NextResponse.json({ error: queryError }, { status: 400, headers: PUBLIC_API_CORS_HEADERS });
  }
  const auth = await authorizePublicApi(req);
  if (!auth.ok) return auth.response;
  return forwardPublicTransit(req, "/v1/alerts", auth.quota);
}
