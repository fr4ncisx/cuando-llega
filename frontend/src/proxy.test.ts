import { NextRequest } from "next/server";
import { afterEach, describe, expect, test } from "vitest";
import { proxy } from "./proxy";

describe("Next.js proxy security boundaries", () => {
  afterEach(() => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.CORS_ALLOWED_ORIGIN;
  });

  test("strips spoofed x-cl-surface header on passenger routes", () => {
    const req = new NextRequest("http://localhost:3000/info", {
      headers: {
        host: "localhost:3000",
        "x-cl-surface": "admin",
      },
    });
    const res = proxy(req);
    expect(res.headers.get("x-middleware-request-x-cl-surface")).toBeNull();
    expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  });

  test("sets x-cl-surface to admin only on admin routes", () => {
    const req = new NextRequest("http://localhost:3000/admin/login", {
      headers: {
        host: "localhost:3000",
        "x-cl-surface": "developers",
      },
    });
    const res = proxy(req);
    expect(res.headers.get("x-middleware-request-x-cl-surface")).toBe("admin");
  });

  test("ignores forged x-forwarded-host and x-forwarded-proto on developers redirect", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://cuandollega.ar";
    const req = new NextRequest("https://cuandollega.ar/developers/docs", {
      headers: {
        host: "cuandollega.ar",
        "x-forwarded-host": "evil.example",
        "x-forwarded-proto": "javascript",
      },
    });
    const res = proxy(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://developers.cuandollega.ar/docs");
  });

  test("ignores forged x-forwarded-host when redirecting passenger routes off developers host", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://cuandollega.ar";
    const req = new NextRequest("https://developers.cuandollega.ar/admin/login", {
      headers: {
        host: "developers.cuandollega.ar",
        "x-forwarded-host": "developers.evil.example",
        "x-forwarded-proto": "https, http",
      },
    });
    const res = proxy(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://cuandollega.ar/admin/login");
  });
});
