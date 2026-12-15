import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_CARRIERS, DEFAULT_TERMINALS_COORDINATES } from "@/domain/arrivals";
import {
  authorizePublicApi,
  forwardPublicTransit,
  PUBLIC_API_CORS_HEADERS,
  publicOptionsResponse,
  validateArrivalsQuery,
} from "@/infrastructure/bff/public-api";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return publicOptionsResponse();
}

export async function GET(req: NextRequest) {
  const queryError = validateArrivalsQuery(req);
  if (queryError) {
    return NextResponse.json({ error: queryError }, { status: 400, headers: PUBLIC_API_CORS_HEADERS });
  }
  const auth = await authorizePublicApi(req);
  if (!auth.ok) return auth.response;
  return forwardPublicTransit(req, "/v1/arrivals", auth.quota, (payload) => ({
    version: "v1",
    serverTime: payload.serverTime,
    origin: payload.origin,
    destination: payload.destination,
    terminals: payload.terminals ?? DEFAULT_TERMINALS_COORDINATES,
    carriers: payload.carriers && payload.carriers.length > 0 ? payload.carriers : DEFAULT_CARRIERS,
    routes: payload.routes ?? [],
  }));
}
