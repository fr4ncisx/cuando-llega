import { NextRequest, NextResponse } from "next/server";
import { buildDevelopersOrigin, buildPassengerOrigin, isDevelopersHost } from "@/domain/developers-url";

const PASSENGER_ONLY_PREFIXES = ["/schedules", "/map", "/alerts", "/info", "/privacy", "/report", "/admin"];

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

  const rawHost = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  const protocol = req.headers.get("x-forwarded-proto")
    ? `${req.headers.get("x-forwarded-proto")}:`
    : req.nextUrl.protocol;

  if (isDevelopersHost(rawHost)) {
    if (PASSENGER_ONLY_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
      const passengerOrigin = buildPassengerOrigin(rawHost, protocol);
      return NextResponse.redirect(`${passengerOrigin}${pathname}${search}`, 307);
    }

    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-cl-surface", "developers");

    if (pathname === "/") {
      const target = req.nextUrl.clone();
      target.pathname = "/developers";
      return NextResponse.rewrite(target, { request: { headers: requestHeaders } });
    }
    if (pathname === "/docs") {
      const target = req.nextUrl.clone();
      target.pathname = "/developers/docs";
      return NextResponse.rewrite(target, { request: { headers: requestHeaders } });
    }
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  if (pathname === "/developers" || pathname === "/developers/docs") {
    const devOrigin = buildDevelopersOrigin(rawHost, protocol);
    const devPath = pathname === "/developers/docs" ? "/docs" : "/";
    return NextResponse.redirect(`${devOrigin}${devPath}${search}`, 307);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png).*)"],
};
