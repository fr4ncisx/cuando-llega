import { NextRequest } from "next/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  authorizePublicApi,
  extractPublicApiKey,
  validateAlertsQuery,
  validateArrivalsQuery,
} from "./public-api";

describe("public API v1 gateway helpers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("extracts cl_dev_ key from X-API-Key or Bearer header and rejects malformed tokens", () => {
    const validKey = "cl_dev_" + "a".repeat(64);
    const reqHeader = new NextRequest("http://localhost:3000/api/v1/arrivals", {
      headers: { "x-api-key": validKey },
    });
    expect(extractPublicApiKey(reqHeader)).toBe(validKey);

    const reqBearer = new NextRequest("http://localhost:3000/api/v1/arrivals", {
      headers: { authorization: `Bearer ${validKey}` },
    });
    expect(extractPublicApiKey(reqBearer)).toBe(validKey);

    const reqInvalid = new NextRequest("http://localhost:3000/api/v1/arrivals", {
      headers: { "x-api-key": "short" },
    });
    expect(extractPublicApiKey(reqInvalid)).toBeNull();
  });

  test("enforces allowlisted query params for arrivals and alerts", () => {
    expect(validateArrivalsQuery(new NextRequest("http://localhost/api/v1/arrivals?origin=santa_fe&mode=direct&carrier=etacer"))).toBeNull();
    expect(validateArrivalsQuery(new NextRequest("http://localhost/api/v1/arrivals?origin=rosario"))).not.toBeNull();
    expect(validateArrivalsQuery(new NextRequest("http://localhost/api/v1/arrivals?mode=plane"))).not.toBeNull();
    expect(validateAlertsQuery(new NextRequest("http://localhost/api/v1/alerts?origin=all"))).toBeNull();
    expect(validateAlertsQuery(new NextRequest("http://localhost/api/v1/alerts?origin=invalid"))).not.toBeNull();
  });

  test("authorizePublicApi returns 401 on missing key and 429 on upstream rate limit", async () => {
    const missing = await authorizePublicApi(new NextRequest("http://localhost/api/v1/arrivals"));
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.response.status).toBe(401);
      expect(missing.response.headers.get("access-control-allow-origin")).toBe("*");
      expect(missing.response.headers.get("access-control-allow-credentials")).toBeNull();
    }

    const validKey = "cl_dev_" + "b".repeat(64);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "rate limit", limit: 60, remaining: 0, retryAfterSeconds: 42 }), {
          status: 429,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    const limited = await authorizePublicApi(
      new NextRequest("http://localhost/api/v1/arrivals", { headers: { "x-api-key": validKey } }),
    );
    expect(limited.ok).toBe(false);
    if (!limited.ok) {
      expect(limited.response.status).toBe(429);
      expect(limited.response.headers.get("x-ratelimit-remaining")).toBe("0");
      expect(limited.response.headers.get("retry-after")).toBe("42");
    }
  });

  test("authorizePublicApi forwards fingerprint telemetry and preserves 403 abuse ban", async () => {
    const validKey = "cl_dev_" + "c".repeat(64);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "acceso bloqueado",
          code: "abuse_banned",
          reason: "ráfaga extrema",
          banId: "ban_123",
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const banned = await authorizePublicApi(
      new NextRequest("http://localhost/api/v1/arrivals", {
        headers: {
          "x-api-key": validKey,
          "x-forwarded-for": "190.10.20.30, 10.0.0.1",
          "user-agent": "Scraper/1.0",
          "accept-language": "es-AR",
          "x-device-fingerprint": "fp-abc",
        },
      }),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1] as { body: string };
    expect(JSON.parse(init.body)).toMatchObject({
      apiKey: validKey,
      clientIp: "190.10.20.30",
      userAgent: "Scraper/1.0",
      acceptLanguage: "es-AR",
      deviceFingerprint: "fp-abc",
    });
    expect(banned.ok).toBe(false);
    if (!banned.ok) {
      expect(banned.response.status).toBe(403);
      const json = (await banned.response.json()) as { code: string; banId: string };
      expect(json.code).toBe("abuse_banned");
      expect(json.banId).toBe("ban_123");
    }
  });
});
