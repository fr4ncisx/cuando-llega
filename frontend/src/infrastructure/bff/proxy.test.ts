import { NextRequest } from "next/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { pickAllowedSearchParams, proxyJson } from "./proxy";

describe("BFF proxy OWASP security controls", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.INTERNAL_SERVICE_TOKEN;
  });

  test("pickAllowedSearchParams strips unexpected query keys", () => {
    const params = new URLSearchParams("origin=santa_fe&carrier=etacer&admin=true&__proto__=pollute");
    expect(pickAllowedSearchParams(params, ["origin", "carrier", "mode", "limit"])).toBe(
      "?origin=santa_fe&carrier=etacer",
    );
  });

  test("rejects cross-origin mutating requests with 403 when forwarding cookies", async () => {
    const req = new NextRequest("http://localhost:3000/api/developer/keys", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Test" }),
    });
    const res = await proxyJson(req, "http://127.0.0.1:8082/v1/developer/keys", {
      forwardCookies: true,
    });
    expect(res.status).toBe(403);
  });

  test("rejects cross-origin mutating requests with forged x-forwarded-host", async () => {
    const req = new NextRequest("http://localhost:3000/api/developer/keys", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        "x-forwarded-host": "evil.example",
        origin: "https://evil.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Test" }),
    });
    const res = await proxyJson(req, "http://127.0.0.1:8082/v1/developer/keys", {
      forwardCookies: true,
    });
    expect(res.status).toBe(403);
  });

  test("rejects oversized BFF payloads with 413 before forwarding", async () => {
    const oversized = "a".repeat(65 * 1024);
    const req = new NextRequest("http://localhost:3000/api/telemetry", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "content-type": "application/json",
      },
      body: oversized,
    });
    const res = await proxyJson(req, "http://127.0.0.1:8082/v1/telemetry");
    expect(res.status).toBe(413);
  });

  test("attaches internal service token and omits untrusted x-forwarded-for", async () => {
    process.env.INTERNAL_SERVICE_TOKEN = "internal-test-token-12345678901234567890";
    const captured: { headers: Headers | null } = { headers: null };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      captured.headers = new Headers(init?.headers);
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const req = new NextRequest("http://localhost:3000/api/developer/keys", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "x-forwarded-for": "198.51.100.99",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Panel" }),
    });
    const res = await proxyJson(req, "http://127.0.0.1:8082/v1/developer/keys", {
      forwardCookies: true,
    });
    expect(res.status).toBe(200);
    expect(captured.headers?.get("x-internal-service-token")).toBe(
      "internal-test-token-12345678901234567890",
    );
    expect(captured.headers?.get("x-forwarded-for")).toBeNull();
  });
});
