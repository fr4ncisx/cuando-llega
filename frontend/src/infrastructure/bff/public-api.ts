import { NextRequest, NextResponse } from "next/server";
import type { ArrivalsResponse } from "@/domain/arrivals";
import {
  internalServiceToken,
  pickAllowedSearchParams,
  telemetryAuthBaseUrl,
  transitBaseUrl,
} from "@/infrastructure/bff/proxy";

export const PUBLIC_API_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "X-API-Key, Authorization, Content-Type",
  "Access-Control-Expose-Headers": "X-RateLimit-Limit, X-RateLimit-Remaining, Retry-After",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
};

const VALID_ORIGINS = new Set(["santa_fe", "parana"]);
const VALID_ALERT_ORIGINS = new Set(["all", "santa_fe", "parana"]);
const VALID_MODES = new Set(["all", "direct", "route"]);
const CARRIER_SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;

export function publicOptionsResponse(): NextResponse {
  return new NextResponse(null, { status: 204, headers: PUBLIC_API_CORS_HEADERS });
}

export function extractPublicApiKey(req: NextRequest): string | null {
  const headerKey = req.headers.get("x-api-key")?.trim();
  let candidate = headerKey ?? "";
  if (!candidate) {
    const authHeader = req.headers.get("authorization")?.trim() ?? "";
    if (authHeader.toLowerCase().startsWith("bearer ")) {
      candidate = authHeader.slice(7).trim();
    }
  }
  if (!candidate.startsWith("cl_dev_") || candidate.length < 24 || candidate.length > 128) {
    return null;
  }
  return candidate;
}

interface VerifiedQuota {
  limit: number;
  remaining: number;
}

type AuthOutcome =
  | { ok: true; quota: VerifiedQuota }
  | { ok: false; response: NextResponse };

function extractVerifyTelemetry(req: NextRequest) {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  return {
    clientIp: forwarded || realIp || "",
    userAgent: req.headers.get("user-agent") ?? "",
    acceptLanguage: req.headers.get("accept-language") ?? "",
    deviceFingerprint: req.headers.get("x-device-fingerprint") ?? "",
    clientHash: req.headers.get("x-client-hash") ?? "",
  };
}

export async function authorizePublicApi(req: NextRequest): Promise<AuthOutcome> {
  const apiKey = extractPublicApiKey(req);
  if (!apiKey) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Missing or malformed API key. Provide X-API-Key or Authorization Bearer cl_dev_..." },
        {
          status: 401,
          headers: {
            ...PUBLIC_API_CORS_HEADERS,
            "WWW-Authenticate": 'Bearer realm="CuandoLlega Public API v1"',
          },
        },
      ),
    };
  }

  const telemetry = extractVerifyTelemetry(req);
  const verifyHeaders: Record<string, string> = { "Content-Type": "application/json" };
  const internalToken = internalServiceToken();
  if (internalToken) {
    verifyHeaders["X-Internal-Service-Token"] = internalToken;
  }
  try {
    const verifyRes = await fetch(`${telemetryAuthBaseUrl()}/v1/developer/keys/verify`, {
      method: "POST",
      headers: verifyHeaders,
      body: JSON.stringify({ apiKey, ...telemetry }),
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });

    const payload = (await verifyRes.json().catch(() => null)) as {
      error?: string;
      code?: string;
      reason?: string;
      banId?: string;
      ipExpiresAt?: string;
      strikeCount?: number;
      limit?: number;
      remaining?: number;
      retryAfterSeconds?: number;
    } | null;

    if (verifyRes.status === 403) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: payload?.error ?? "API key or client blocked by abuse policy",
            code: payload?.code ?? "abuse_banned",
            reason: payload?.reason,
            banId: payload?.banId,
            ipExpiresAt: payload?.ipExpiresAt,
          },
          { status: 403, headers: PUBLIC_API_CORS_HEADERS },
        ),
      };
    }

    if (verifyRes.status === 429) {
      const retryAfter = String(payload?.retryAfterSeconds ?? 60);
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: payload?.error ?? "API key rate limit exceeded",
            code: payload?.code,
            strikeCount: payload?.strikeCount,
            limit: payload?.limit ?? 60,
            remaining: 0,
            retryAfterSeconds: payload?.retryAfterSeconds ?? 60,
          },
          {
            status: 429,
            headers: {
              ...PUBLIC_API_CORS_HEADERS,
              "X-RateLimit-Limit": String(payload?.limit ?? 60),
              "X-RateLimit-Remaining": "0",
              "Retry-After": retryAfter,
            },
          },
        ),
      };
    }

    if (!verifyRes.ok) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Invalid or revoked API key" },
          {
            status: 401,
            headers: {
              ...PUBLIC_API_CORS_HEADERS,
              "WWW-Authenticate": 'Bearer realm="CuandoLlega Public API v1"',
            },
          },
        ),
      };
    }

    return {
      ok: true,
      quota: {
        limit: payload?.limit ?? 60,
        remaining: payload?.remaining ?? 59,
      },
    };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "API key verification service temporarily unavailable" },
        { status: 503, headers: PUBLIC_API_CORS_HEADERS },
      ),
    };
  }
}

export function validateArrivalsQuery(req: NextRequest): string | null {
  const origin = req.nextUrl.searchParams.get("origin");
  const carrier = req.nextUrl.searchParams.get("carrier");
  const mode = req.nextUrl.searchParams.get("mode");
  if (origin && !VALID_ORIGINS.has(origin)) return "Invalid origin parameter; expected santa_fe or parana";
  if (carrier && carrier !== "all" && !CARRIER_SLUG_RE.test(carrier)) return "Invalid carrier slug";
  if (mode && !VALID_MODES.has(mode)) return "Invalid mode parameter; expected all, direct, or route";
  return null;
}

export function validateAlertsQuery(req: NextRequest): string | null {
  const origin = req.nextUrl.searchParams.get("origin");
  if (origin && !VALID_ALERT_ORIGINS.has(origin)) {
    return "Invalid origin parameter; expected all, santa_fe, or parana";
  }
  return null;
}

export async function forwardPublicTransit(
  req: NextRequest,
  targetPath: string,
  quota: VerifiedQuota,
  project?: (data: ArrivalsResponse) => unknown,
): Promise<NextResponse> {
  const suffix = pickAllowedSearchParams(req.nextUrl.searchParams, ["origin", "carrier", "mode", "limit"]);
  const headers: Record<string, string> = {
    ...PUBLIC_API_CORS_HEADERS,
    "X-RateLimit-Limit": String(quota.limit),
    "X-RateLimit-Remaining": String(quota.remaining),
  };

  try {
    const upstream = await fetch(`${transitBaseUrl()}${targetPath}${suffix}`, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    const text = await upstream.text();
    if (!upstream.ok) {
      return NextResponse.json(
        { error: "Upstream transit service returned an error" },
        { status: upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502, headers },
      );
    }
    if (project) {
      const parsed = JSON.parse(text) as ArrivalsResponse;
      return NextResponse.json(project(parsed), { status: 200, headers });
    }
    return new NextResponse(text, {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": "application/json; charset=utf-8",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Upstream transit service unavailable" },
      { status: 502, headers },
    );
  }
}
