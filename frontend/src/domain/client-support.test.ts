import { afterEach, describe, expect, test, vi } from "vitest";
import {
  APP_VERSION,
  CLIENT_HASH_STORAGE_KEY,
  ensureClientSupportHash,
  resetClientSupportCacheForTest,
  submitBugReport,
} from "./client-support";

describe("client support version, sha256 identity, and copy audit cooldown", () => {
  afterEach(() => {
    window.localStorage.clear();
    resetClientSupportCacheForTest();
    vi.unstubAllGlobals();
  });

  test("registers client hash against /api/client-id and persists sha256 locally", async () => {
    const validSha = "a".repeat(64);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ clientHash: validSha, appVersion: APP_VERSION }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const hash = await ensureClientSupportHash();
    expect(hash).toBe(validSha);
    expect(window.localStorage.getItem(CLIENT_HASH_STORAGE_KEY)).toBe(validSha);
  });

  test("submits bug report with automatically attached sha256 and version", async () => {
    const validSha = "c".repeat(64);
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ reportCode: "RPT-ABCD1234", appVersion: APP_VERSION, createdAt: "2026-12-08T19:30:00Z" }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchSpy);

    const res = await submitBugReport({
      clientHash: validSha,
      category: "schedules",
      description: "El horario figura incorrecto desde Santa Fe.",
      route: "/report",
      challengeToken: "tok-1234567890abcdef",
      challengeNonce: "42",
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.receipt.reportCode).toBe("RPT-ABCD1234");
    }
    const sentBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    expect(sentBody.clientHash).toBe(validSha);
    expect(sentBody.appVersion).toBe(APP_VERSION);
    expect(sentBody.category).toBe("schedules");
  });
});
