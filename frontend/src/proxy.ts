import { NextRequest, NextResponse } from "next/server";
import {
  buildDevelopersOrigin,
  buildPassengerOrigin,
  isDevelopersHost,
  resolveTrustedProtocol,
  resolveTrustedRequestHost,
} from "@/domain/developers-url";

const PASSENGER_ONLY_PREFIXES = ["/schedules", "/map", "/alerts", "/info", "/privacy", "/report", "/admin"];

function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function buildContentSecurityPolicy(nonce: string): string {
  const scriptPolicy =
    process.env.NODE_ENV === "development"
      ? `script-src 'self' 'nonce-${nonce}' 'unsafe-eval' https://challenges.cloudflare.com`
      : `script-src 'self' 'nonce-${nonce}' https://challenges.cloudflare.com`;
  return [
    "default-src 'self'",
    scriptPolicy,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://tile.openstreetmap.org https://*.tile.openstreetmap.org",
    "font-src 'self' data:",
    "connect-src 'self' https://challenges.cloudflare.com",
    "frame-src https://challenges.cloudflare.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/logos/") ||
    pathname === "/favicon.ico" ||
    pathname === "/icon.svg" ||
    pathname === "/apple-icon.png"
  ) {
    return NextResponse.next();
  }

  const nonce = generateCspNonce();
  const cspHeader = buildContentSecurityPolicy(nonce);

  const rawHost = resolveTrustedRequestHost(
    req.headers.get("x-forwarded-host"),
    req.headers.get("host"),
    req.nextUrl.host,
    [process.env.NEXT_PUBLIC_APP_URL, process.env.CORS_ALLOWED_ORIGIN],
  );
  const protocol = resolveTrustedProtocol(req.headers.get("x-forwarded-proto"), req.nextUrl.protocol);

  if (isDevelopersHost(rawHost)) {
    if (PASSENGER_ONLY_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
      const passengerOrigin = buildPassengerOrigin(rawHost, protocol);
      return NextResponse.redirect(`${passengerOrigin}${pathname}${search}`, 307);
    }

    const requestHeaders = new Headers(req.headers);
    requestHeaders.delete("x-cl-surface");
    requestHeaders.set("x-cl-surface", "developers");
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("content-security-policy", cspHeader);

    if (pathname === "/") {
      const target = req.nextUrl.clone();
      target.pathname = "/developers";
      const res = NextResponse.rewrite(target, { request: { headers: requestHeaders } });
      res.headers.set("Content-Security-Policy", cspHeader);
      return res;
    }
    if (pathname === "/docs") {
      const target = req.nextUrl.clone();
      target.pathname = "/developers/docs";
      const res = NextResponse.rewrite(target, { request: { headers: requestHeaders } });
      res.headers.set("Content-Security-Policy", cspHeader);
      return res;
    }
    const res = NextResponse.next({ request: { headers: requestHeaders } });
    res.headers.set("Content-Security-Policy", cspHeader);
    return res;
  }

  if (pathname === "/developers" || pathname.startsWith("/developers/")) {
    const devOrigin = buildDevelopersOrigin(rawHost, protocol);
    const devPath = pathname.slice("/developers".length) || "/";
    return NextResponse.redirect(`${devOrigin}${devPath}${search}`, 307);
  }

  const requestHeaders = new Headers(req.headers);
  requestHeaders.delete("x-cl-surface");
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    requestHeaders.set("x-cl-surface", "admin");
  }
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", cspHeader);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", cspHeader);
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png).*)"],
};
