import { NextRequest, NextResponse } from "next/server";

export function transitBaseUrl(): string {
  return process.env.TRANSIT_SERVICE_URL || "http://127.0.0.1:8081";
}

export function telemetryAuthBaseUrl(): string {
  return process.env.TELEMETRY_AUTH_SERVICE_URL || "http://127.0.0.1:8082";
}

export async function proxyJson(
  req: NextRequest,
  targetUrl: string,
  options: { forwardCookies?: boolean; cacheControl?: string } = {},
): Promise<NextResponse> {
  const headers = new Headers();
  const contentType = req.headers.get("content-type");
  if (contentType) {
    headers.set("content-type", contentType);
  }
  if (options.forwardCookies) {
    const cookie = req.headers.get("cookie");
    if (cookie) headers.set("cookie", cookie);
  }
  for (const headerName of [
    "x-forwarded-for",
    "x-real-ip",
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
    bodyText = await req.text();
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
