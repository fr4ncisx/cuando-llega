import { NextRequest, NextResponse } from "next/server";
import { resolveTrustedRequestHost } from "@/domain/developers-url";

const MAX_BFF_BODY_BYTES = 64 * 1024;
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function transitBaseUrl(): string {
  return process.env.TRANSIT_SERVICE_URL || "http://127.0.0.1:8081";
}

export function telemetryAuthBaseUrl(): string {
  return process.env.TELEMETRY_AUTH_SERVICE_URL || "http://127.0.0.1:8082";
}

export function internalServiceToken(): string {
  return (process.env.INTERNAL_SERVICE_TOKEN ?? "").trim();
}

export function pickAllowedSearchParams(
  searchParams: URLSearchParams,
  allowedKeys: readonly string[],
): string {
  const filtered = new URLSearchParams();
  for (const key of allowedKeys) {
    const val = searchParams.get(key);
    if (val !== null && val !== "") {
      filtered.set(key, val);
    }
  }
  const encoded = filtered.toString();
  return encoded ? `?${encoded}` : "";
}

function isSameOriginMutation(req: NextRequest): boolean {
  const expectedHost = resolveTrustedRequestHost(
    req.headers.get("x-forwarded-host"),
    req.headers.get("host"),
    req.nextUrl.host,
    [process.env.NEXT_PUBLIC_APP_URL, process.env.CORS_ALLOWED_ORIGIN],
  );
  if (!expectedHost) return false;

  const originHeader = req.headers.get("origin");
  if (originHeader) {
    try {
      return new URL(originHeader).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  const refererHeader = req.headers.get("referer");
  if (refererHeader) {
    try {
      return new URL(refererHeader).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  return process.env.APP_ENV !== "production";
}

export async function proxyJson(
  req: NextRequest,
  targetUrl: string,
  options: { forwardCookies?: boolean; cacheControl?: string } = {},
): Promise<NextResponse> {
  if (options.forwardCookies && MUTATING_METHODS.has(req.method) && !isSameOriginMutation(req)) {
    return NextResponse.json(
      { code: "forbidden_origin", message: "cross-origin mutation rejected" },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
  }

  const headers = new Headers();
  const contentType = req.headers.get("content-type");
  if (contentType) {
    headers.set("content-type", contentType);
  }
  if (options.forwardCookies) {
    const cookie = req.headers.get("cookie");
    if (cookie) headers.set("cookie", cookie);
  }
  const internalToken = internalServiceToken();
  if (internalToken) {
    headers.set("x-internal-service-token", internalToken);
  }
  for (const headerName of [
    "user-agent",
    "accept-language",
    "x-device-fingerprint",
    "x-client-hash",
  ]) {
    const val = req.headers.get(headerName);
    if (val) {
      headers.set(headerName, val);
    }
  }

  let bodyText: string | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const declaredLen = Number(req.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLen) && declaredLen > MAX_BFF_BODY_BYTES) {
      return NextResponse.json(
        { code: "payload_too_large", message: "request payload exceeds limit" },
        { status: 413, headers: { "cache-control": "no-store" } },
      );
    }
    bodyText = await req.text();
    if (new TextEncoder().encode(bodyText).byteLength > MAX_BFF_BODY_BYTES) {
      return NextResponse.json(
        { code: "payload_too_large", message: "request payload exceeds limit" },
        { status: 413, headers: { "cache-control": "no-store" } },
      );
    }
  }

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body: bodyText,
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });

    const responseHeaders = new Headers();
    const upstreamCT = upstream.headers.get("content-type");
    if (upstreamCT) {
      responseHeaders.set("content-type", upstreamCT);
    }
    responseHeaders.set("cache-control", options.cacheControl ?? "no-store");

    if (options.forwardCookies) {
      const setCookies = upstream.headers.getSetCookie();
      for (const sc of setCookies) {
        responseHeaders.append("set-cookie", sc);
      }
    }

    const raw = upstream.status === 204 ? null : await upstream.text();
    return new NextResponse(raw, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return NextResponse.json(
      { code: "upstream_unavailable", message: "backend service unavailable" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
